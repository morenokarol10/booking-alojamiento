/**
 * Rate-limiting en el borde de /api/v1 (Semanas 8, 11 y 16).
 *
 * Es la función que haría un API Gateway (Kong, plugin rate-limiting),
 * aplicada dentro de NestJS porque web y app entran directo al backend.
 * Protege contra abuso y contra fuerza bruta en el login (OWASP API4:
 * consumo de recursos sin límite).
 *
 * - Ventana fija por IP del cliente.
 * - Al superar el límite responde 429 con `Retry-After`, que la app móvil
 *   ya respeta en sus reintentos.
 * - Siempre envía `RateLimit-Limit`, `RateLimit-Remaining` y `RateLimit-Reset`
 *   para que el cliente sepa cuánto le queda.
 * - NO se aplica a /api/v2 (Booking): ese tráfico ya lo limita su Gateway
 *   y cambiarlo podría romper el contrato de integración.
 *
 * Limitación conocida (documentada): el contador vive en memoria; con una
 * sola instancia en Azure es exacto. Si se escala a varias instancias habría
 * que moverlo a un almacenamiento compartido (por ejemplo Redis).
 */
import type { NextFunction, Request, Response } from 'express';

export interface OpcionesRateLimit {
  nombre: string;
  /** Peticiones permitidas por ventana y por IP. */
  limite: number;
  ventanaMs: number;
  /** Reloj inyectable para pruebas. */
  ahora?: () => number;
}

interface Contador {
  cantidad: number;
  reiniciaEn: number;
}

/**
 * IP real del cliente. En Azure App Service el proxy agrega la IP que vio al
 * final de `X-Forwarded-For` (a veces con puerto: "1.2.3.4:5678"); se usa la
 * última entrada porque las anteriores las puede escribir el propio cliente.
 */
export function ipCliente(request: Request): string {
  const cabecera = request.headers['x-forwarded-for'];
  const texto = Array.isArray(cabecera) ? cabecera.join(',') : cabecera;
  const ultima = texto?.split(',').map((parte) => parte.trim()).filter(Boolean).pop();
  const candidata = ultima ?? request.socket?.remoteAddress ?? 'desconocida';
  // Quita el puerto en IPv4 ("1.2.3.4:5678") y los corchetes en IPv6 ("[::1]:80").
  const ipv6 = /^\[([^\]]+)\](?::\d+)?$/.exec(candidata);
  if (ipv6) return ipv6[1];
  return /^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(candidata)
    ? candidata.slice(0, candidata.lastIndexOf(':'))
    : candidata;
}

export function crearRateLimit(opciones: OpcionesRateLimit) {
  const ahora = opciones.ahora ?? Date.now;
  const contadores = new Map<string, Contador>();
  let ultimaLimpieza = ahora();

  function limpiar(momento: number) {
    if (momento - ultimaLimpieza < opciones.ventanaMs) return;
    ultimaLimpieza = momento;
    for (const [clave, contador] of contadores) {
      if (contador.reiniciaEn <= momento) contadores.delete(clave);
    }
  }

  return function rateLimitMiddleware(
    request: Request,
    response: Response,
    next: NextFunction,
  ): void {
    if (request.method === 'OPTIONS') {
      next(); // preflight CORS: no cuenta
      return;
    }
    const momento = ahora();
    limpiar(momento);

    const clave = ipCliente(request);
    let contador = contadores.get(clave);
    if (!contador || contador.reiniciaEn <= momento) {
      contador = { cantidad: 0, reiniciaEn: momento + opciones.ventanaMs };
      contadores.set(clave, contador);
    }
    contador.cantidad += 1;

    const segundosParaReinicio = Math.max(
      1,
      Math.ceil((contador.reiniciaEn - momento) / 1000),
    );
    response.setHeader('RateLimit-Limit', String(opciones.limite));
    response.setHeader(
      'RateLimit-Remaining',
      String(Math.max(0, opciones.limite - contador.cantidad)),
    );
    response.setHeader('RateLimit-Reset', String(segundosParaReinicio));

    if (contador.cantidad > opciones.limite) {
      response.setHeader('Retry-After', String(segundosParaReinicio));
      response.status(429).json({
        statusCode: 429,
        error: 'Too Many Requests',
        message: `Demasiadas solicitudes (${opciones.nombre}). Espera ${segundosParaReinicio} s y vuelve a intentarlo.`,
      });
      return;
    }
    next();
  };
}

/** Límite general de la API del producto: 300 peticiones por minuto por IP. */
export const RATE_LIMIT_API_V1: OpcionesRateLimit = {
  nombre: 'API',
  limite: 300,
  ventanaMs: 60_000,
};

/** Login y registro: 10 intentos por minuto por IP (contra fuerza bruta). */
export const RATE_LIMIT_AUTH: OpcionesRateLimit = {
  nombre: 'inicio de sesión',
  limite: 10,
  ventanaMs: 60_000,
};
