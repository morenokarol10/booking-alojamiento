/**
 * Correlation-ID en TODO el backend (Semanas 6, 10 y 16).
 *
 * Cada petición HTTP recibe un identificador que la sigue de punta a punta:
 *  1. Si el cliente envía `X-Correlation-ID` con formato válido, se usa ese
 *     (la app móvil manda uno por petición; Booking manda el suyo).
 *  2. Si no envía ninguno, se genera un UUID y se escribe en la petición,
 *     para que los controladores /api/v2 que ya lo leían usen el mismo.
 *  3. Si envía uno con formato inválido, NO se toca: el contrato v2 con
 *     Booking exige responder 400 en ese caso (lo hacen sus controladores).
 *  4. Se devuelve en la cabecera de respuesta `X-Correlation-ID`.
 *  5. Queda disponible en todo el código de esa petición con
 *     `correlationIdActual()` (AsyncLocalStorage), por ejemplo para enviarlo
 *     a Booking en el check-in.
 *  6. Al terminar, se escribe una línea de log con método, ruta, estado,
 *     duración y el ID (log estructurado; sin cuerpos ni cabeceras sensibles).
 *
 * Con ese ID se encuentra en los logs de Azure todo lo que pasó en una
 * petición concreta que reporta un usuario o el equipo de Booking.
 */
import { Logger } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const CORRELATION_HEADER = 'x-correlation-id';
/** Mismo formato que ya valida el contrato v2 de integración. */
const FORMATO_VALIDO = /^[A-Za-z0-9._:-]{4,64}$/;

const almacenamiento = new AsyncLocalStorage<{ correlationId: string }>();
const logger = new Logger('HTTP');

/** ID de correlación de la petición en curso (undefined fuera de una petición). */
export function correlationIdActual(): string | undefined {
  return almacenamiento.getStore()?.correlationId;
}

function leerCabecera(request: Request): string | undefined {
  const valor = request.headers[CORRELATION_HEADER];
  return Array.isArray(valor) ? valor[0] : valor;
}

export function correlationIdMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const recibido = leerCabecera(request);
  let correlationId: string;
  if (recibido === undefined || recibido === '') {
    correlationId = randomUUID();
    request.headers[CORRELATION_HEADER] = correlationId;
  } else if (FORMATO_VALIDO.test(recibido)) {
    correlationId = recibido;
  } else {
    // Formato inválido: se deja la cabecera original para que /api/v2
    // responda 400; para el log y la respuesta se usa un ID propio.
    correlationId = randomUUID();
  }

  response.setHeader('X-Correlation-ID', correlationId);

  if (request.originalUrl.startsWith('/api/')) {
    const inicio = process.hrtime.bigint();
    response.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - inicio) / 1e6;
      const ruta = request.originalUrl.split('?')[0];
      const linea = `${request.method} ${ruta} ${response.statusCode} ${ms.toFixed(0)}ms correlationId=${correlationId}`;
      if (response.statusCode >= 500) logger.error(linea);
      else if (response.statusCode >= 400) logger.warn(linea);
      else logger.log(linea);
    });
  }

  almacenamiento.run({ correlationId }, () => next());
}
