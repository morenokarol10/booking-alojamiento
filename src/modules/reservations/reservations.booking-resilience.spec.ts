import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  NextFunction,
  Request as ExpressRequest,
  Response as ExpressResponse,
} from 'express';
import { correlationIdMiddleware } from '../../common/http/correlation-id.middleware';
import { ReservationsService } from './reservations.service';

describe('ReservationsService · resiliencia del check-in hacia Booking Core', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function createService() {
    const service = new ReservationsService(
      {} as SupabaseClient,
      {
        get: jest.fn((key: string) =>
          key === 'API_KEY' ? 'server-secret' : undefined,
        ),
      } as never,
    );
    jest.spyOn(service['logger'], 'warn').mockImplementation(() => undefined);
    return service;
  }

  it('informa el HTTP 503 de Booking sin perder el motivo', async () => {
    const service = createService();
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: false, status: 503 } as Response);

    await expect(
      service['notifyBookingCoreCheckin']('ORD-HTL-AB12', 2),
    ).resolves.toEqual({
      ok: false,
      reason: 'Booking Core respondió HTTP 503',
    });
  });

  it('abre el circuito tras 5 fallos transitorios y deja de llamar a Booking', async () => {
    const service = createService();
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('ECONNRESET'));

    for (let i = 0; i < 5; i += 1) {
      await service['notifyBookingCoreCheckin']('ORD-HTL-AB12', 2);
    }
    const result = await service['notifyBookingCoreCheckin'](
      'ORD-HTL-AB12',
      2,
    );

    expect(fetch).toHaveBeenCalledTimes(5);
    expect(result).toMatchObject({ ok: false });
    expect((result as { reason: string }).reason).toContain(
      'circuito abierto',
    );
  });

  it('un 409 de Booking sigue contando como check-in ya registrado', async () => {
    const service = createService();
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: false, status: 409 } as Response);

    await expect(
      service['notifyBookingCoreCheckin']('ORD-HTL-AB12', 2),
    ).resolves.toEqual({ ok: true });
    expect(service['bookingCheckinBreaker'].state).toBe('CLOSED');
  });

  it('envía a Booking el mismo X-Correlation-ID de la petición original', async () => {
    const service = createService();
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: true, status: 200 } as Response);
    const request = {
      headers: { 'x-correlation-id': 'recepcion-0001' },
      method: 'POST',
      originalUrl: '/api/v1/reservas/x/checkin',
    } as unknown as ExpressRequest;
    const response = {
      setHeader: jest.fn(),
      on: jest.fn(),
    } as unknown as ExpressResponse;

    await new Promise<void>((resolve, reject) => {
      correlationIdMiddleware(request, response, (() => {
        service['notifyBookingCoreCheckin']('ORD-HTL-AB12', 2).then(
          () => resolve(),
          reject,
        );
      }) as NextFunction);
    });

    const [, opciones] = fetch.mock.calls[0];
    expect((opciones?.headers as Record<string, string>)['X-Correlation-ID']).toBe(
      'recepcion-0001',
    );
  });
});
