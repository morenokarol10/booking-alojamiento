import { EventEmitter } from 'node:events';
import type { NextFunction, Request, Response } from 'express';
import {
  correlationIdActual,
  correlationIdMiddleware,
} from './correlation-id.middleware';

describe('correlationIdMiddleware', () => {
  function crear(cabecera?: string, url = '/api/v1/alojamientos') {
    const request = {
      headers: cabecera === undefined ? {} : { 'x-correlation-id': cabecera },
      method: 'GET',
      originalUrl: url,
    } as unknown as Request;
    const emisor = new EventEmitter();
    const response = Object.assign(emisor, {
      statusCode: 200,
      setHeader: jest.fn(),
    }) as unknown as Response & { setHeader: jest.Mock };
    return { request, response };
  }

  it('reutiliza un X-Correlation-ID válido y lo devuelve en la respuesta', () => {
    const { request, response } = crear('app-1234-abcd');
    let visto: string | undefined;
    correlationIdMiddleware(request, response, (() => {
      visto = correlationIdActual();
    }) as NextFunction);

    expect(visto).toBe('app-1234-abcd');
    expect(response.setHeader).toHaveBeenCalledWith(
      'X-Correlation-ID',
      'app-1234-abcd',
    );
  });

  it('genera un UUID si no llega ninguno y lo deja en la petición para /api/v2', () => {
    const { request, response } = crear();
    let visto: string | undefined;
    correlationIdMiddleware(request, response, (() => {
      visto = correlationIdActual();
    }) as NextFunction);

    expect(visto).toMatch(/^[0-9a-f-]{36}$/);
    expect(request.headers['x-correlation-id']).toBe(visto);
  });

  it('no modifica un ID inválido, para que /api/v2 responda 400 según su contrato', () => {
    const { request, response } = crear('ID CON ESPACIOS!');
    correlationIdMiddleware(request, response, (() => undefined) as NextFunction);

    expect(request.headers['x-correlation-id']).toBe('ID CON ESPACIOS!');
    const [, devuelto] = response.setHeader.mock.calls[0] as [string, string];
    expect(devuelto).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('fuera de una petición no hay ID de correlación', () => {
    expect(correlationIdActual()).toBeUndefined();
  });

  it('mantiene el ID a través de operaciones asíncronas de la misma petición', async () => {
    const { request, response } = crear('async-flow-01');
    const visto = await new Promise<string | undefined>((resolve) => {
      correlationIdMiddleware(request, response, (() => {
        setTimeout(() => resolve(correlationIdActual()), 5);
      }) as NextFunction);
    });
    expect(visto).toBe('async-flow-01');
  });
});
