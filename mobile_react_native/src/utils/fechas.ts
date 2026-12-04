/**
 * Fechas y reglas de negocio (guía RDA3 §6 y §7 Alojamientos).
 * Ecuador (America/Guayaquil) es UTC-5 todo el año, sin horario de verano.
 */

const DIA_MS = 86_400_000;
const OFFSET_GUAYAQUIL_MS = 5 * 3_600_000;

/** Date local -> "YYYY-MM-DD" (la fecha que eligió el usuario en el selector). */
export function aFechaIso(fecha: Date): string {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** "YYYY-MM-DD" -> Date local a medianoche. */
export function deFechaIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function sumarDias(fecha: Date, dias: number): Date {
  const copia = new Date(fecha);
  copia.setDate(copia.getDate() + dias);
  return copia;
}

/** Hoy en Ecuador como "YYYY-MM-DD". */
export function hoyGuayaquil(): string {
  return new Date(Date.now() - OFFSET_GUAYAQUIL_MS).toISOString().slice(0, 10);
}

/** noches = max(1, round((checkOut − checkIn) / 1 día)) — guía §7. */
export function calcularNoches(checkIn: Date, checkOut: Date): number {
  return Math.max(1, Math.round((checkOut.getTime() - checkIn.getTime()) / DIA_MS));
}

/** Horas que faltan para el check-in (14:00 de Guayaquil = 19:00 UTC). */
export function horasHastaCheckin(fechaCheckin: string): number {
  const inicio = Date.parse(`${fechaCheckin}T19:00:00Z`);
  if (Number.isNaN(inicio)) return Number.NaN;
  return (inicio - Date.now()) / 3_600_000;
}

/**
 * Misma regla que el backend (POST /api/v1/reservas/:id/cancelar): se puede
 * cancelar una reserva confirmada del sitio mientras su check-in no haya pasado.
 * Las reservas hechas en Booking solo se cancelan desde Booking.
 * El backend siempre tiene la última palabra.
 */
export function puedeCancelar(reserva: {
  estado: string;
  estadoIntegracion: string | null;
  fechaCheckin: string;
  externalOrderId: string | null;
}): boolean {
  if (reserva.estado !== 'confirmada' || reserva.externalOrderId) return false;
  // Con el check-in ya registrado la estancia empezó: no se cancela.
  if (reserva.estadoIntegracion === 'CHECKED_IN' || reserva.estadoIntegracion === 'CHECKED_OUT') {
    return false;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reserva.fechaCheckin)) return false; // que decida el backend
  return reserva.fechaCheckin >= hoyGuayaquil();
}

/** Política del backend: reembolso del 100 % si faltan 48 h o más para el check-in. */
export const HORAS_REEMBOLSO = 48;

export function tieneReembolso(fechaCheckin: string): boolean {
  return horasHastaCheckin(fechaCheckin) >= HORAS_REEMBOLSO;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** "2026-12-20" -> "dom 20 dic 2026". */
export function formatoFecha(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || 'Fecha no disponible';
  const fecha = deFechaIso(iso.slice(0, 10));
  return `${DIAS[fecha.getDay()]} ${fecha.getDate()} ${MESES[fecha.getMonth()]} ${fecha.getFullYear()}`;
}

export const MESES_LARGOS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

/** "2026-12-20", "2026-12-22" -> "20–22 dic 2026" (o "30 dic 2026 – 2 ene 2027"). */
export function formatoRango(desde: string, hasta: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(desde) || !/^\d{4}-\d{2}-\d{2}/.test(hasta)) {
    return `${desde} – ${hasta}`;
  }
  const a = deFechaIso(desde.slice(0, 10));
  const b = deFechaIso(hasta.slice(0, 10));
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${a.getDate()}–${b.getDate()} ${MESES[a.getMonth()]} ${a.getFullYear()}`;
  }
  const corta = (f: Date) => `${f.getDate()} ${MESES[f.getMonth()]}`;
  return a.getFullYear() === b.getFullYear()
    ? `${corta(a)} – ${corta(b)} ${b.getFullYear()}`
    : `${corta(a)} ${a.getFullYear()} – ${corta(b)} ${b.getFullYear()}`;
}

/** "2026-12-20" -> "20 dic". */
export function formatoFechaCorta(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso;
  const f = deFechaIso(iso.slice(0, 10));
  return `${f.getDate()} ${MESES[f.getMonth()]}`;
}

export function formatoDinero(valor: number | null, moneda = 'USD'): string {
  if (valor === null) return 'Precio no disponible';
  const simbolo = moneda === 'USD' ? 'US$' : moneda;
  return `${simbolo} ${valor.toFixed(2)}`;
}
