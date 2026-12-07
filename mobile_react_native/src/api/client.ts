/**
 * Cliente HTTP de la app (guía RDA3 §5). Solo consume rutas que YA existen en
 * el backend desplegado en Azure; no crea ni modifica nada del servidor.
 *
 *  - Catálogo y detalle ........ GET  /api/v1/alojamientos[/:id]         (público)
 *  - Disponibilidad por tipo ... GET  /api/v2/alojamientos/:codigo/availability (público)
 *  - Cotización (precio + IVA) . POST /api/v2/alojamientos/availability  (público)
 *  - Login / registro .......... POST /api/v1/auth/login | /register
 *  - Crear reserva ............. POST /api/v1/reservas  (JWT + Idempotency-Key)
 *  - Mis reservas .............. GET  /api/v1/reservas/mis-reservas (JWT)
 *  - Cancelar .................. POST /api/v1/reservas/:id/cancelar (JWT)
 *
 * Resiliencia (Semanas 15 y 16): las lecturas y la creación de la reserva se
 * reintentan solas ante fallos transitorios (ver utils/reintentos.ts). La
 * cancelación NO se reintenta sola: no lleva clave de idempotencia.
 */
import { AxiosError, create, isAxiosError } from 'axios';
import * as Crypto from 'expo-crypto';
import { API_URL } from '../config';
import {
  AlojamientoDetalle,
  Cotizacion,
  esObjeto,
  extraerLista,
  extraerObjeto,
  normalizarAlojamientoDetalle,
  normalizarCotizacion,
  normalizarDisponibilidad,
  normalizarReserva,
  normalizarServicioItem,
  normalizarUsuario,
  Reserva,
  ServicioItem,
  Usuario,
} from '../types';
import {
  conReintentos,
  esFalloTransitorio,
  OpcionesReintento,
  REINTENTO_LECTURA,
  REINTENTO_RESERVA,
} from '../utils/reintentos';

const TIMEOUT_LECTURA = 20_000;
const TIMEOUT_RESERVA = 45_000; // reservas y cancelaciones

export const apiClient = create({
  baseURL: API_URL,
  timeout: TIMEOUT_LECTURA,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
});

// Token de la sesión actual (lo fija SessionContext al iniciar/cerrar sesión).
let tokenActual: string | null = null;
export function setAuthToken(token: string | null) {
  tokenActual = token;
}

// Trazabilidad: un X-Correlation-Id por petición, y el token si hay sesión.
// La Idempotency-Key NO se genera aquí: la pasa quien llama (ver §5.1).
apiClient.interceptors.request.use((config) => {
  config.headers.set('X-Correlation-Id', Crypto.randomUUID());
  if (tokenActual && !config.headers.has('Authorization')) {
    config.headers.set('Authorization', `Bearer ${tokenActual}`);
  }
  return config;
});

// Sesión vencida (Semana 16.3): si el servidor rechaza el token con 401, se
// avisa a SessionContext para que cierre la sesión y pida login de nuevo.
let alVencerSesion: (() => void) | null = null;
export function setManejadorSesionVencida(manejador: (() => void) | null) {
  alVencerSesion = manejador;
}

apiClient.interceptors.response.use(undefined, (error: unknown) => {
  if (
    isAxiosError(error) &&
    error.response?.status === 401 &&
    error.config?.headers?.has('Authorization')
  ) {
    alVencerSesion?.();
  }
  return Promise.reject(error);
});

/** Tipo de fallo, para que cada pantalla muestre el mensaje correcto. */
export type TipoFallo = 'sesion' | 'prohibido' | 'transitorio' | 'permanente';
export function clasificarFallo(e: unknown): TipoFallo {
  const status = estadoHttp(e);
  if (status === 401) return 'sesion';
  if (status === 403) return 'prohibido';
  return esFalloTransitorio(e) ? 'transitorio' : 'permanente';
}

/** Código HTTP de un error de axios (undefined si fue de red o timeout). */
export function estadoHttp(e: unknown): number | undefined {
  return isAxiosError(e) ? e.response?.status : undefined;
}

/**
 * Mensaje legible de un error. Entiende ProblemDetails RFC 7807 (`detail`, de
 * /api/v2) y el formato de NestJS (`message` texto o lista, de /api/v1).
 */
export function mensajeDeError(e: unknown): string {
  const err = e as AxiosError<unknown>;
  if (err?.code === 'ECONNABORTED') return 'El servidor tardó demasiado en responder.';
  const data = err?.response?.data;
  if (esObjeto(data)) {
    if (typeof data.detail === 'string' && data.detail) return data.detail;
    if (Array.isArray(data.message)) return data.message.map(String).join('\n');
    if (typeof data.message === 'string' && data.message) return data.message;
    if (typeof data.title === 'string' && data.title) return data.title;
  }
  if (err?.response) return `Error del servidor (HTTP ${err.response.status}).`;
  return 'No se pudo conectar con el servidor. Revisa tu conexión.';
}

// ---------------------------------------------------------------- Catálogo

/** Catálogo. Lanza el error: la PANTALLA decide qué mostrar. */
export async function getCatalogo(ciudad?: string): Promise<ServicioItem[]> {
  const params = ciudad?.trim() ? { ciudad: ciudad.trim() } : undefined;
  const { data } = await conReintentos(
    () => apiClient.get('/api/v1/alojamientos', { params }),
    REINTENTO_LECTURA,
  );
  return extraerLista(data)
    .map(normalizarServicioItem)
    .filter((item) => item.id !== '');
}

export async function getAlojamiento(id: string): Promise<AlojamientoDetalle> {
  const { data } = await conReintentos(
    () => apiClient.get(`/api/v1/alojamientos/${encodeURIComponent(id)}`),
    REINTENTO_LECTURA,
  );
  return normalizarAlojamientoDetalle(extraerObjeto(data));
}

/** Habitaciones libres por tipo para el rango de fechas (clave = código del tipo). */
export async function getDisponibilidad(
  codigoIntegracion: string,
  checkin: string,
  checkout: string,
): Promise<Record<string, number | null>> {
  const { data } = await conReintentos(
    () =>
      apiClient.get(
        `/api/v2/alojamientos/${encodeURIComponent(codigoIntegracion)}/availability`,
        { params: { checkin, checkout } },
      ),
    REINTENTO_LECTURA,
  );
  return normalizarDisponibilidad(data);
}

export interface SolicitudCotizacion {
  codigoIntegracion: string;
  tipoHabitacionCodigo: string;
  fechaInicio: string;
  fechaFin: string;
  cantidadHabitaciones: number;
  adultos: number;
}

/** Precio exacto con IVA y una cotización (cotizacionId) que se usa al reservar. */
export async function cotizar(s: SolicitudCotizacion): Promise<Cotizacion> {
  const { data } = await apiClient.post('/api/v2/alojamientos/availability', {
    alojamientoId: s.codigoIntegracion,
    tipoHabitacionCodigo: s.tipoHabitacionCodigo,
    fechaInicio: s.fechaInicio,
    fechaFin: s.fechaFin,
    cantidadHabitaciones: s.cantidadHabitaciones,
    ocupantes: { adultos: s.adultos, ninos: 0 },
  });
  const cotizacion = normalizarCotizacion(data);
  if (!cotizacion) throw new Error('El servidor no devolvió una cotización válida.');
  return cotizacion;
}

// ---------------------------------------------------------------- Cuenta

export interface SesionApi {
  token: string;
  expiraEn: number | null; // epoch en segundos
  usuario: Usuario;
}

function leerSesion(data: unknown): SesionApi | null {
  const cuerpo = extraerObjeto(data);
  const sesion = esObjeto(cuerpo.session) ? cuerpo.session : null;
  const usuario = normalizarUsuario(cuerpo.user);
  const token = sesion && typeof sesion.accessToken === 'string' ? sesion.accessToken : null;
  if (!token || !usuario) return null;
  return {
    token,
    expiraEn: typeof sesion?.expiresAt === 'number' ? sesion.expiresAt : null,
    usuario,
  };
}

export async function iniciarSesion(email: string, password: string): Promise<SesionApi> {
  const { data } = await apiClient.post('/api/v1/auth/login', { email, password });
  const sesion = leerSesion(data);
  if (!sesion) throw new Error('La respuesta de inicio de sesión no trae una sesión válida.');
  return sesion;
}

export interface DatosRegistro {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  cedula: string;
}

/** Registra un cliente. Devuelve la sesión, o null si debe confirmar el correo. */
export async function registrarse(
  datos: DatosRegistro,
): Promise<{ sesion: SesionApi | null; mensaje: string | null }> {
  const { data } = await apiClient.post('/api/v1/auth/register', datos);
  return {
    sesion: leerSesion(data),
    mensaje: esObjeto(data) && typeof data.message === 'string' ? data.message : null,
  };
}

// ---------------------------------------------------------------- Reservas

export interface SolicitudReserva {
  alojamientoId: string; // UUID del alojamiento
  tipoHabitacionCodigo: string;
  cantidadHabitaciones: number;
  fechaCheckin: string;
  fechaCheckout: string;
  numHuespedes: number;
  cotizacionId: string;
}

/**
 * Reserva atómica con la clave de idempotencia del intento actual (§5.1).
 * Ante un fallo transitorio se reintenta sola con LA MISMA clave: si el
 * primer intento sí llegó a registrarse, el backend devuelve esa misma
 * reserva en lugar de crear otra.
 */
export async function crearReserva(
  payload: SolicitudReserva,
  idempotencyKey: string,
  alReintentar?: OpcionesReintento['alReintentar'],
): Promise<Reserva> {
  const { data } = await conReintentos(
    () =>
      apiClient.post(
        '/api/v1/reservas',
        { ...payload, metodoPagoSimulado: 'tarjeta' },
        { timeout: TIMEOUT_RESERVA, headers: { 'Idempotency-Key': idempotencyKey } },
      ),
    { ...REINTENTO_RESERVA, alReintentar },
  );
  return normalizarReserva(extraerObjeto(data));
}

export async function getMisReservas(): Promise<Reserva[]> {
  const { data } = await conReintentos(
    () => apiClient.get('/api/v1/reservas/mis-reservas'),
    REINTENTO_LECTURA,
  );
  return extraerLista(data).map(normalizarReserva);
}

export async function cancelarReserva(reservaId: string): Promise<Reserva> {
  const { data } = await apiClient.post(
    `/api/v1/reservas/${encodeURIComponent(reservaId)}/cancelar`,
    { confirmacionPagoSimulado: true },
    { timeout: TIMEOUT_RESERVA },
  );
  return normalizarReserva(extraerObjeto(data));
}
