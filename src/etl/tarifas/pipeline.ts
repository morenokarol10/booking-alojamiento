/**
 * Pipeline ETL de tarifas (Semana 14), como código de producción: versionado,
 * con pruebas (pipeline.spec.ts) y con dependencias inyectables.
 *
 *   EXTRACT ...... catálogo por la API pública + CSV del channel manager legado
 *   TRANSFORM .... ambos al modelo canónico TarifaCanonica
 *   CALIDAD ...... cinco dimensiones; lo que falla va a la dead-letter
 *   LOAD ......... upsert por clave natural (seguro de repetir)
 *   EVENTO ....... pipeline.completado con el resumen de la ejecución
 *
 * El catálogo se valida primero y se usa como fuente de verdad para revisar
 * la consistencia del archivo legado.
 */
import { validarCalidad } from './calidad';
import {
  extraerCatalogoApi,
  transformarCatalogoApi,
  transformarCsvLegado,
} from './extraer-transformar';
import {
  claveNatural,
  DimensionCalidad,
  RegistroRechazado,
  TarifaCanonica,
} from './modelo-canonico';

export interface ResumenEjecucion {
  ejecucionId: string;
  inicio: string;
  fin: string;
  leidos: { api: number; legado: number };
  cargados: number;
  rechazados: number;
  porDimension: Partial<Record<DimensionCalidad, number>>;
}

export interface DependenciasPipeline {
  ejecucionId: string;
  hoy: string; // YYYY-MM-DD
  apiBaseUrl: string;
  leerArchivoLegado: () => Promise<string>;
  /** Registra la ejecución como EN_CURSO antes de cargar nada. */
  iniciarEjecucion: (ejecucionId: string, inicio: string) => Promise<void>;
  cargarTarifas: (tarifas: TarifaCanonica[], ejecucionId: string) => Promise<void>;
  guardarDeadLetter: (rechazados: RegistroRechazado[], ejecucionId: string) => Promise<void>;
  /** Cierra la ejecución como COMPLETADA con sus métricas. */
  finalizarEjecucion: (resumen: ResumenEjecucion) => Promise<void>;
  /** Cierra la ejecución como FALLIDA (no se publica ningún evento). */
  marcarFallida: (ejecucionId: string, mensaje: string) => Promise<void>;
  publicarEvento: (tipo: 'pipeline.completado', resumen: ResumenEjecucion) => Promise<void>;
  fetchFn?: typeof fetch;
  ahora?: () => Date;
  log?: (mensaje: string) => void;
}

export async function ejecutarPipelineTarifas(
  d: DependenciasPipeline,
): Promise<ResumenEjecucion> {
  const ahora = d.ahora ?? (() => new Date());
  const log = d.log ?? (() => undefined);
  const inicio = ahora().toISOString();
  await d.iniciarEjecucion(d.ejecucionId, inicio);
  try {
    return await correr(d, inicio, ahora, log);
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : String(error);
    await d.marcarFallida(d.ejecucionId, mensaje).catch(() => undefined);
    throw error;
  }
}

async function correr(
  d: DependenciasPipeline,
  inicio: string,
  ahora: () => Date,
  log: (mensaje: string) => void,
): Promise<ResumenEjecucion> {
  // EXTRACT
  log('Extrayendo catálogo desde la API…');
  const catalogo = await extraerCatalogoApi(d.apiBaseUrl, d.fetchFn);
  log('Leyendo archivo legado del channel manager…');
  const csv = await d.leerArchivoLegado();

  // TRANSFORM + CALIDAD (catálogo primero: es la referencia)
  const candidatosApi = transformarCatalogoApi(catalogo, d.hoy);
  const api = validarCalidad(candidatosApi, d.hoy);
  const referencia = new Map(api.validos.map((t) => [claveNatural(t), t]));

  const candidatosLegado = transformarCsvLegado(csv);
  const legado = validarCalidad(candidatosLegado, d.hoy, referencia);

  const validos = [...api.validos, ...legado.validos];
  const rechazados = [...api.rechazados, ...legado.rechazados];

  // LOAD (upsert idempotente) + DEAD-LETTER
  log(`Cargando ${validos.length} tarifas válidas…`);
  await d.cargarTarifas(validos, d.ejecucionId);
  if (rechazados.length > 0) {
    await d.guardarDeadLetter(rechazados, d.ejecucionId);
  }

  const porDimension: ResumenEjecucion['porDimension'] = {};
  for (const r of rechazados) {
    porDimension[r.dimension] = (porDimension[r.dimension] ?? 0) + 1;
  }
  const resumen: ResumenEjecucion = {
    ejecucionId: d.ejecucionId,
    inicio,
    fin: ahora().toISOString(),
    leidos: { api: candidatosApi.length, legado: candidatosLegado.length },
    cargados: validos.length,
    rechazados: rechazados.length,
    porDimension,
  };

  await d.finalizarEjecucion(resumen);
  // El evento se publica DESPUÉS de cargar: nunca anuncia datos que no existen.
  await d.publicarEvento('pipeline.completado', resumen);
  return resumen;
}
