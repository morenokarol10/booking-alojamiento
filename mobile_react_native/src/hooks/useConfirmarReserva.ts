/**
 * Reserva atómica con Idempotency-Key (guía RDA3 §5.1; Semanas 15 y 16).
 *
 * La clave identifica UNA intención de compra: se genera una vez al abrir la
 * confirmación y se reutiliza en cada reintento (automático o manual), así el
 * backend devuelve la misma reserva en vez de crear dos ni descontar dos
 * veces el inventario. Si el cliente vuelve atrás y cambia fechas o
 * habitaciones, se abre una confirmación nueva con otra clave.
 *
 * Fases que ve el cliente (nunca se confunde "en curso" con "falló"):
 *  - enviando ....... primer intento en camino.
 *  - reintentando ... el servidor falló de forma transitoria; la app
 *                     reintenta sola con la misma clave.
 *  - incierto ....... se agotaron los reintentos sin respuesta clara: la
 *                     reserva PUDO registrarse. Reintentar es seguro.
 *  - sesion ......... el token venció (401). Tras volver a iniciar sesión se
 *                     confirma con la misma clave, así se obtiene el estado
 *                     real en vez de dar la reserva por perdida.
 *  - rechazado ...... error permanente (sin cupo, datos inválidos, 403...).
 */
import * as Crypto from 'expo-crypto';
import { useCallback, useRef, useState } from 'react';
import {
  clasificarFallo,
  crearReserva,
  estadoHttp,
  mensajeDeError,
  SolicitudReserva,
} from '../api/client';
import type { Reserva } from '../types';

export type FaseReserva =
  | 'inactivo'
  | 'enviando'
  | 'reintentando'
  | 'incierto'
  | 'sesion'
  | 'rechazado';

export interface ProgresoReintento {
  intento: number;
  total: number;
}

export function useConfirmarReserva(payload: SolicitudReserva) {
  const claveRef = useRef(Crypto.randomUUID()); // una por apertura de la pantalla
  const enviandoRef = useRef(false); // bloquea el doble toque antes de que React repinte
  const [fase, setFase] = useState<FaseReserva>('inactivo');
  const [progreso, setProgreso] = useState<ProgresoReintento | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [estado, setEstado] = useState<number | undefined>(undefined);

  async function confirmar(): Promise<Reserva | null> {
    if (enviandoRef.current) return null;
    enviandoRef.current = true;
    setFase('enviando');
    setProgreso(null);
    setError(null);
    setEstado(undefined);
    try {
      const reserva = await crearReserva(payload, claveRef.current, ({ intento, total }) => {
        setFase('reintentando');
        setProgreso({ intento, total });
      });
      setFase('inactivo');
      return reserva;
    } catch (e) {
      const status = estadoHttp(e);
      setEstado(status);
      switch (clasificarFallo(e)) {
        case 'sesion':
          setFase('sesion');
          setError(
            'Tu sesión venció. Inicia sesión de nuevo y confirma: se enviará la misma solicitud, así que tu reserva no se duplicará.',
          );
          break;
        case 'transitorio':
          setFase('incierto');
          setError(
            'No pudimos confirmar tu reserva porque el servidor no respondió a tiempo. Es posible que sí se haya registrado: pulsa Reintentar (se envía la misma solicitud y no se duplicará) o revisa Mis reservas.',
          );
          break;
        default:
          setFase('rechazado');
          setError(mensajeDeError(e));
      }
      return null;
    } finally {
      enviandoRef.current = false;
      setProgreso(null);
    }
  }

  /** Borra el aviso de sesión vencida cuando el cliente vuelve a iniciar sesión. */
  const limpiarAvisoSesion = useCallback(() => {
    setFase((actual) => (actual === 'sesion' ? 'inactivo' : actual));
    setError((actual) => (actual?.startsWith('Tu sesión venció') ? null : actual));
    setEstado((actual) => (actual === 401 ? undefined : actual));
  }, []);

  const enviando = fase === 'enviando' || fase === 'reintentando';
  return { confirmar, enviando, error, estado, fase, progreso, limpiarAvisoSesion };
}
