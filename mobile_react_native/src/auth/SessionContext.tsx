/**
 * Sesión del cliente (guía RDA3 §5.2). El login lo hace el backend
 * (POST /api/v1/auth/login); la app solo guarda el token JWT que devuelve, en
 * el almacenamiento cifrado del teléfono (expo-secure-store). No hay claves de
 * Supabase ni secretos en la app.
 */
import * as SecureStore from 'expo-secure-store';
import React, {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { SesionApi, setAuthToken } from '../api/client';

const CLAVE = 'sesion_cliente';

interface SessionValue {
  sesion: SesionApi | null;
  cargando: boolean;
  guardarSesion: (sesion: SesionApi) => Promise<void>;
  cerrarSesion: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

function vigente(sesion: SesionApi): boolean {
  return sesion.expiraEn === null || sesion.expiraEn * 1000 > Date.now() + 30_000;
}

async function leer(): Promise<SesionApi | null> {
  try {
    const texto = await SecureStore.getItemAsync(CLAVE);
    if (!texto) return null;
    const sesion = JSON.parse(texto) as SesionApi;
    return sesion?.token && sesion.usuario ? sesion : null;
  } catch {
    return null; // sin almacenamiento seguro (p. ej. web): sesión solo en memoria
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<SesionApi | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    void leer().then((guardada) => {
      if (guardada && vigente(guardada)) {
        setAuthToken(guardada.token);
        setSesion(guardada);
      } else if (guardada) {
        void SecureStore.deleteItemAsync(CLAVE).catch(() => undefined);
      }
      setCargando(false);
    });
  }, []);

  const guardarSesion = useCallback(async (nueva: SesionApi) => {
    setAuthToken(nueva.token);
    setSesion(nueva);
    await SecureStore.setItemAsync(CLAVE, JSON.stringify(nueva)).catch(() => undefined);
  }, []);

  const cerrarSesion = useCallback(async () => {
    setAuthToken(null);
    setSesion(null);
    await SecureStore.deleteItemAsync(CLAVE).catch(() => undefined);
  }, []);

  const valor = useMemo(
    () => ({ sesion, cargando, guardarSesion, cerrarSesion }),
    [sesion, cargando, guardarSesion, cerrarSesion],
  );
  return <SessionContext.Provider value={valor}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const valor = useContext(SessionContext);
  if (!valor) throw new Error('useSession debe usarse dentro de SessionProvider.');
  return valor;
}
