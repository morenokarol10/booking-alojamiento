/**
 * Reintentos con backoff exponencial y jitter (Semana 15.1 y 16.3).
 *
 * Reglas:
 *  - Solo se reintenta un fallo TRANSITORIO: sin respuesta (red caída,
 *    timeout) o HTTP 408, 425, 429, 500, 502, 503, 504.
 *  - Un error permanente (400, 401, 403, 404, 409, 422...) NO se reintenta:
 *    repetirlo daría el mismo resultado.
 *  - Cada espera crece (1 s, 2 s, 4 s...) con un factor aleatorio 0,5–1,0
 *    para que muchos teléfonos no reintenten a la vez al volver el servidor.
 *  - Si el servidor manda Retry-After (429/503), se respeta ese tiempo.
 *
 * Solo debe envolver operaciones idempotentes: lecturas GET, o la creación
 * de la reserva porque viaja SIEMPRE con la misma Idempotency-Key.
 */
import { isAxiosError } from 'axios';

const ESTADOS_TRANSITORIOS = new Set([408, 425, 429, 500, 502, 503, 504]);

export interface OpcionesReintento {
  /** Intentos totales, incluido el primero. */
  intentos: number;
  /** Espera base antes del primer reintento. */
  baseMs: number;
  /** Tope de cada espera. */
  maxMs: number;
  /** Se llama antes de cada reintento (para avisar en pantalla). */
  alReintentar?: (info: { intento: number; total: number; esperaMs: number }) => void;
  /** Inyectables para pruebas. */
  esperar?: (ms: number) => Promise<void>;
  azar?: () => number;
}

export const REINTENTO_LECTURA: OpcionesReintento = { intentos: 3, baseMs: 800, maxMs: 4_000 };
export const REINTENTO_RESERVA: OpcionesReintento = { intentos: 4, baseMs: 1_000, maxMs: 8_000 };

/** true si el error es de red/timeout o un HTTP que vale la pena reintentar. */
export function esFalloTransitorio(error: unknown): boolean {
  if (!isAxiosError(error)) return false;
  if (!error.response) return true; // sin respuesta: red caída o timeout
  return ESTADOS_TRANSITORIOS.has(error.response.status);
}

/** Segundos de la cabecera Retry-After convertidos a ms (null si no hay). */
function retryAfterMs(error: unknown): number | null {
  if (!isAxiosError(error)) return null;
  const valor = error.response?.headers?.['retry-after'];
  const segundos = Number(Array.isArray(valor) ? valor[0] : valor);
  return Number.isFinite(segundos) && segundos >= 0 ? segundos * 1000 : null;
}

/** Espera del reintento número `n` (1 = primer reintento). */
export function calcularEspera(
  n: number,
  opciones: Pick<OpcionesReintento, 'baseMs' | 'maxMs'>,
  azar: () => number = Math.random,
): number {
  const exponencial = Math.min(opciones.baseMs * 2 ** (n - 1), opciones.maxMs);
  return Math.round(exponencial * (0.5 + azar() * 0.5));
}

const dormir = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function conReintentos<T>(
  operacion: () => Promise<T>,
  opciones: OpcionesReintento,
): Promise<T> {
  const esperar = opciones.esperar ?? dormir;
  const azar = opciones.azar ?? Math.random;
  let ultimoError: unknown;

  for (let intento = 1; intento <= opciones.intentos; intento += 1) {
    try {
      return await operacion();
    } catch (error) {
      ultimoError = error;
      const quedan = intento < opciones.intentos;
      if (!quedan || !esFalloTransitorio(error)) throw error;

      const pedido = retryAfterMs(error);
      const esperaMs =
        pedido !== null ? Math.min(pedido, opciones.maxMs) : calcularEspera(intento, opciones, azar);
      opciones.alReintentar?.({ intento: intento + 1, total: opciones.intentos, esperaMs });
      await esperar(esperaMs);
    }
  }
  throw ultimoError;
}
