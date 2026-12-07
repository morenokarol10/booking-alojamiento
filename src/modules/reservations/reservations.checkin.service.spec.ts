import type { SupabaseClient } from '@supabase/supabase-js';
import { ReservationsService } from './reservations.service';

function createSupabase(reservation: Record<string, unknown>) {
  const lookupQuery = {
    select: jest.fn(),
    eq: jest.fn(),
    maybeSingle: jest
      .fn()
      .mockResolvedValue({ data: reservation, error: null }),
  };
  lookupQuery.select.mockReturnValue(lookupQuery);
  lookupQuery.eq.mockReturnValue(lookupQuery);

  const updateQuery = {
    update: jest.fn(),
    eq: jest.fn(),
    select: jest.fn(),
    maybeSingle: jest
      .fn()
      .mockResolvedValue({ data: { id: reservation.id }, error: null }),
  };
  updateQuery.update.mockReturnValue(updateQuery);
  updateQuery.eq.mockReturnValue(updateQuery);
  updateQuery.select.mockReturnValue(updateQuery);

  const from = jest
    .fn()
    .mockReturnValueOnce(lookupQuery)
    .mockReturnValueOnce(updateQuery)
    .mockReturnValue({
      insert: jest.fn().mockResolvedValue({ data: null, error: null }),
    });
  const rpc = jest.fn().mockResolvedValue({ data: null, error: null });
  return {
    client: { from, rpc } as unknown as SupabaseClient,
    from,
    rpc,
    updateQuery,
  };
}

describe('ReservationsService in-person check-in', () => {
  const externalOrderId = 'ORD-HTL-AB12';

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('sends the exact Booking Core check-in payload and persists the confirmed state', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-01-20T19:00:00.000Z'));
    const { client, updateQuery, rpc } = createSupabase({
      id: 'reservation-uuid',
      external_order_id: externalOrderId,
      estado_integracion: 'CONFIRMED',
      huespedes_reales: null,
      fecha_checkin: '2027-01-20',
      fecha_checkout: '2027-01-22',
    });
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: true, status: 200 } as Response);
    const service = new ReservationsService(client, {
      get: jest.fn((key: string) =>
        key === 'API_KEY' ? 'server-secret' : undefined,
      ),
    } as never);

    await expect(
      service.checkIn(externalOrderId, { huespedesReales: 2 }),
    ).resolves.toMatchObject({
      data: {
        external_order_id: externalOrderId,
        estado: 'CONFIRMADO_ASISTIDO',
        huespedes_reales: 2,
      },
    });
    expect(fetch).toHaveBeenCalledWith(
      new URL(
        `https://booking-core-api.azurewebsites.net/api/v1/reservas/${externalOrderId}/checkin`,
      ),
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': 'server-secret',
          // Fuera de una petición HTTP se genera un ID nuevo para la traza.
          'X-Correlation-ID': expect.stringMatching(/^[0-9a-f-]{36}$/),
        },
        body: JSON.stringify({
          external_order_id: externalOrderId,
          estado: 'CONFIRMADO_ASISTIDO',
          huespedes_reales: 2,
        }),
      }),
    );
    expect(rpc).toHaveBeenCalledWith(
      'validate_alojamiento_checkin_room_state',
      { p_reservation_id: 'reservation-uuid' },
    );
    expect(updateQuery.update).toHaveBeenCalledWith({
      estado_integracion: 'CHECKED_IN',
      huespedes_reales: 2,
    });
  });

  it('does not contact Booking Core while the assigned room is still being cleaned', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-01-20T19:00:00.000Z'));
    const { client, rpc } = createSupabase({
      id: 'reservation-uuid',
      external_order_id: externalOrderId,
      estado_integracion: 'CONFIRMED',
      huespedes_reales: null,
      fecha_checkin: '2027-01-20',
      fecha_checkout: '2027-01-22',
    });
    rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'ROOM_STILL_CLEANING' },
    });
    const fetch = jest.spyOn(globalThis, 'fetch');
    const service = new ReservationsService(client, {
      get: jest.fn((key: string) =>
        key === 'API_KEY' ? 'server-secret' : undefined,
      ),
    } as never);

    await expect(
      service.checkIn(externalOrderId, { huespedesReales: 2 }),
    ).rejects.toMatchObject({ status: 409 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not call Booking Core again when the same check-in is retried', async () => {
    const { client, from } = createSupabase({
      id: 'reservation-uuid',
      external_order_id: externalOrderId,
      estado_integracion: 'CHECKED_IN',
      huespedes_reales: 2,
    });
    const fetch = jest.spyOn(globalThis, 'fetch');
    const service = new ReservationsService(client, {
      get: jest.fn(),
    } as never);

    await expect(
      service.checkIn(externalOrderId, { huespedesReales: 2 }),
    ).resolves.toMatchObject({
      data: { estado: 'CONFIRMADO_ASISTIDO', huespedes_reales: 2 },
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(from).toHaveBeenCalledTimes(1);
  });

  it('keeps the arrival when Booking Core rejects the confirmation and warns the staff', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-01-20T19:00:00.000Z'));
    const { client, updateQuery } = createSupabase({
      id: 'reservation-uuid',
      external_order_id: externalOrderId,
      estado_integracion: 'CONFIRMED',
      huespedes_reales: null,
      fecha_checkin: '2027-01-20',
      fecha_checkout: '2027-01-22',
    });
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: false, status: 401 } as Response);
    const service = new ReservationsService(client, {
      get: jest.fn((key: string) =>
        key === 'API_KEY' ? 'server-secret' : undefined,
      ),
    } as never);

    const result = await service.checkIn(externalOrderId, {
      huespedesReales: 2,
    });
    expect(updateQuery.update).toHaveBeenCalledWith({
      estado_integracion: 'CHECKED_IN',
      huespedes_reales: 2,
    });
    expect(result).toMatchObject({
      data: { booking_core_confirmado: false },
      warning: 'Booking Core respondió HTTP 401',
    });
  });

  it('registers the arrival even when this server has no API_KEY configured', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-01-20T19:00:00.000Z'));
    const { client, updateQuery } = createSupabase({
      id: 'reservation-uuid',
      external_order_id: externalOrderId,
      estado_integracion: 'CONFIRMED',
      huespedes_reales: null,
      fecha_checkin: '2027-01-20',
      fecha_checkout: '2027-01-22',
    });
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const service = new ReservationsService(client, {
      get: jest.fn(),
    } as never);

    const result = await service.checkIn(externalOrderId, {
      huespedesReales: 1,
    });
    expect(updateQuery.update).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.message).toMatch(/Check-in registrado/);
    expect(result.warning).toMatch(/API_KEY/);
  });

  it('allows an early check-in for a future reservation at any hour', async () => {
    // 2027-01-10 08:00 en Guayaquil (antes de las 14:00 y 10 días antes).
    jest.useFakeTimers().setSystemTime(new Date('2027-01-10T13:00:00.000Z'));
    const { client, updateQuery } = createSupabase({
      id: 'reservation-uuid',
      external_order_id: null,
      estado_integracion: 'CONFIRMED',
      huespedes_reales: null,
      fecha_checkin: '2027-01-20',
      fecha_checkout: '2027-01-22',
    });
    const service = new ReservationsService(client, {
      get: jest.fn(),
    } as never);

    await expect(
      service.checkInMarketplace('reservation-uuid', { huespedesReales: 2 }),
    ).resolves.toMatchObject({ data: { estado: 'CHECKED_IN' } });
    expect(updateQuery.update).toHaveBeenCalledWith({
      estado_integracion: 'CHECKED_IN',
      huespedes_reales: 2,
    });
  });

  it('rejects the check-in when the arrival date already passed', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2027-01-21T19:00:00.000Z'));
    const { client, updateQuery } = createSupabase({
      id: 'reservation-uuid',
      external_order_id: null,
      estado_integracion: 'CONFIRMED',
      huespedes_reales: null,
      fecha_checkin: '2027-01-20',
      fecha_checkout: '2027-01-22',
    });
    const service = new ReservationsService(client, {
      get: jest.fn(),
    } as never);

    await expect(
      service.checkInMarketplace('reservation-uuid', { huespedesReales: 2 }),
    ).rejects.toThrow(/fecha de llegada de esta reserva ya pasó/);
    expect(updateQuery.update).not.toHaveBeenCalled();
  });
});
