/**
 * Reserva atómica con Idempotency-Key (guía RDA3 §5.1).
 * La clave identifica UNA intención de compra: se genera una vez al abrir la
 * confirmación y se reutiliza en cada reintento, así el backend devuelve la
 * misma reserva en vez de crear dos ni descontar dos veces el inventario.
 * Los datos de esta pantalla no cambian; si el cliente vuelve atrás y cambia
 * fechas o habitaciones, se abre una confirmación nueva con otra clave.
 */
import * as Crypto from 'expo-crypto';
import { useRef, useState } from 'react';
import { crearReserva, estadoHttp, mensajeDeError, SolicitudReserva } from '../api/client';
import type { Reserva } from '../types';

export function useConfirmarReserva(payload: SolicitudReserva) {
  const claveRef = useRef(Crypto.randomUUID()); // una por apertura de la pantalla
  const enviandoRef = useRef(false); // bloquea el doble toque antes de que React repinte
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estado, setEstado] = useState<number | undefined>(undefined);

  async function confirmar(): Promise<Reserva | null> {
    if (enviandoRef.current) return null;
    enviandoRef.current = true;
    setEnviando(true);
    setError(null);
    setEstado(undefined);
    try {
      return await crearReserva(payload, claveRef.current);
    } catch (e) {
      const status = estadoHttp(e);
      setEstado(status);
      setError(
        status === 401 || status === 403
          ? mensajeDeError(e)
          : `${mensajeDeError(e)} Puedes reintentar: no se duplicará tu reserva.`,
      );
      return null;
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  }

  return { confirmar, enviando, error, estado };
}
