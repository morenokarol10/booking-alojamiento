/**
 * EXTRACT + TRANSFORM del pipeline de tarifas (Semana 14).
 *
 * Fuente A — API del catálogo: se extrae por la API pública
 *   GET /api/v1/alojamientos, igual que cualquier otro consumidor. El
 *   pipeline NO lee las tablas internas de Supabase (encapsulamiento,
 *   Semana 14.5): si mañana cambia una columna, el pipeline no se rompe.
 *
 * Fuente B — archivo legado de un channel manager (CSV con ';'):
 *   viene con los problemas típicos de un sistema viejo: decimales con coma
 *   ("49,50"), fechas dd/mm/aaaa, códigos en minúsculas, ciudades con
 *   espacios o en mayúsculas. Aquí solo se NORMALIZA el formato; si el dato
 *   es bueno o malo lo decide calidad.ts.
 */
import type { CandidatoTarifa, TarifaCanonica } from './modelo-canonico';

// ------------------------------------------------------------ Fuente A: API

interface TipoHabitacionApi {
  codigo?: unknown;
  precioNoche?: unknown;
}
interface AlojamientoApi {
  codigoIntegracion?: unknown;
  ciudad?: unknown;
  moneda?: unknown;
  tiposHabitacion?: unknown;
}

export async function extraerCatalogoApi(
  baseUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<AlojamientoApi[]> {
  const url = new URL('/api/v1/alojamientos', baseUrl);
  const respuesta = await fetchFn(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!respuesta.ok) {
    throw new Error(`La API del catálogo respondió HTTP ${respuesta.status}.`);
  }
  const cuerpo = (await respuesta.json()) as { data?: unknown };
  if (!Array.isArray(cuerpo.data)) {
    throw new Error('La API del catálogo no devolvió una lista en "data".');
  }
  return cuerpo.data as AlojamientoApi[];
}

/** Cada tipo de habitación del catálogo es una tarifa candidata. */
export function transformarCatalogoApi(
  alojamientos: AlojamientoApi[],
  hoy: string,
): CandidatoTarifa[] {
  const candidatos: CandidatoTarifa[] = [];
  alojamientos.forEach((alojamiento, indice) => {
    const tipos = Array.isArray(alojamiento.tiposHabitacion)
      ? (alojamiento.tiposHabitacion as TipoHabitacionApi[])
      : [];
    for (const tipo of tipos) {
      const precio =
        typeof tipo.precioNoche === 'number' ? tipo.precioNoche : Number.NaN;
      candidatos.push({
        linea: indice + 1,
        original: { ...alojamiento, tiposHabitacion: undefined, tipo },
        tarifa: {
          fuente: 'API_CATALOGO',
          codigoIntegracion: texto(alojamiento.codigoIntegracion),
          tipoHabitacionCodigo: normalizarCodigo(texto(tipo.codigo)),
          ciudad: texto(alojamiento.ciudad),
          precioNoche: Number.isFinite(precio) ? precio.toFixed(2) : undefined,
          moneda: texto(alojamiento.moneda)?.toUpperCase(),
          vigenteDesde: hoy,
        },
      });
    }
  });
  return candidatos;
}

// ------------------------------------------------------ Fuente B: legado CSV

const COLUMNAS_LEGADO = [
  'codigo_alojamiento',
  'tipo_habitacion',
  'ciudad',
  'precio_noche',
  'moneda',
  'fecha_exportacion',
] as const;

/** Lee el CSV del channel manager. La línea 1 es la cabecera. */
export function transformarCsvLegado(contenido: string): CandidatoTarifa[] {
  const lineas = contenido.replace(/^﻿/, '').split(/\r?\n/);
  const candidatos: CandidatoTarifa[] = [];

  lineas.forEach((linea, indice) => {
    if (indice === 0 || linea.trim() === '') return; // cabecera o línea vacía
    const celdas = linea.split(';');
    const original: Record<string, unknown> = { lineaCruda: linea };
    COLUMNAS_LEGADO.forEach((columna, i) => {
      original[columna] = celdas[i];
    });

    const tarifa: Partial<TarifaCanonica> & { fuente: 'LEGADO_CHANNEL_MANAGER' } = {
      fuente: 'LEGADO_CHANNEL_MANAGER',
    };
    if (celdas.length === COLUMNAS_LEGADO.length) {
      tarifa.codigoIntegracion = texto(celdas[0])?.toUpperCase();
      tarifa.tipoHabitacionCodigo = normalizarCodigo(texto(celdas[1]));
      tarifa.ciudad = texto(celdas[2]);
      tarifa.precioNoche = decimalLegado(celdas[3]);
      tarifa.moneda = texto(celdas[4])?.toUpperCase();
      tarifa.vigenteDesde = fechaLegado(celdas[5]);
    }
    candidatos.push({ linea: indice + 1, original, tarifa });
  });
  return candidatos;
}

// ------------------------------------------------------------- utilidades

function texto(valor: unknown): string | undefined {
  if (typeof valor !== 'string') return undefined;
  const limpio = valor.trim().replace(/\s+/g, ' ');
  return limpio === '' ? undefined : limpio;
}

/** "habitación doble" → "HABITACION_DOBLE". */
export function normalizarCodigo(valor: string | undefined): string | undefined {
  if (!valor) return undefined;
  return valor
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** "49,50" o "1.049,50" → "49.50" / "1049.50". Devuelve undefined si no es número. */
export function decimalLegado(valor: string | undefined): string | undefined {
  const limpio = texto(valor);
  if (!limpio) return undefined;
  // Con coma, la coma es el decimal y los puntos son miles ("1.049,50").
  // Sin coma, el punto es el decimal ("49.50").
  const normalizado = limpio.includes(',')
    ? limpio.replace(/\./g, '').replace(',', '.')
    : limpio;
  if (!/^-?\d+(\.\d+)?$/.test(normalizado)) return undefined;
  return Number(normalizado).toFixed(2);
}

/** "05/12/2026" → "2026-12-05". Rechaza fechas imposibles (31/02). */
export function fechaLegado(valor: string | undefined): string | undefined {
  const coincide = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto(valor) ?? '');
  if (!coincide) return undefined;
  const [, dia, mes, anio] = coincide;
  const iso = `${anio}-${mes}-${dia}`;
  const fecha = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().startsWith(iso)
    ? iso
    : undefined;
}
