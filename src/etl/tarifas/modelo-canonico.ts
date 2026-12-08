/**
 * Modelo canónico de TARIFA (Semanas 12 y 14).
 *
 * Es el formato común al que converge todo registro válido, venga de la API
 * del catálogo o del archivo legado del channel manager. La clave natural
 * (alojamiento + tipo de habitación + fuente) permite cargar con upsert:
 * ejecutar el pipeline dos veces no duplica nada.
 */
export type FuenteTarifa = 'API_CATALOGO' | 'LEGADO_CHANNEL_MANAGER';

export interface TarifaCanonica {
  codigoIntegracion: string; // HTL-QUITO-EC9777C0
  tipoHabitacionCodigo: string; // HABITACION_DOBLE
  ciudad: string; // como la escribe el catálogo: "Quito"
  /** Texto decimal con 2 cifras ("49.50"): no se pierde precisión. */
  precioNoche: string;
  moneda: string; // ISO 4217 en mayúsculas
  fuente: FuenteTarifa;
  /** Fecha (YYYY-MM-DD) desde la que la fuente afirma este precio. */
  vigenteDesde: string;
}

/** Dimensiones de calidad de datos (Semana 14.4). */
export type DimensionCalidad =
  | 'COMPLETITUD'
  | 'EXACTITUD'
  | 'CONSISTENCIA'
  | 'ACTUALIDAD'
  | 'UNICIDAD';

export interface RegistroRechazado {
  fuente: FuenteTarifa;
  /** Línea del archivo legado o posición en la respuesta de la API. */
  linea: number;
  dimension: DimensionCalidad;
  motivo: string;
  original: Record<string, unknown>;
}

/** Candidato ya normalizado pero todavía sin validar. */
export interface CandidatoTarifa {
  linea: number;
  original: Record<string, unknown>;
  tarifa: Partial<TarifaCanonica> & { fuente: FuenteTarifa };
}

export function claveNatural(
  t: Pick<TarifaCanonica, 'codigoIntegracion' | 'tipoHabitacionCodigo'>,
): string {
  return `${t.codigoIntegracion}|${t.tipoHabitacionCodigo}`;
}
