/**
 * Punto de entrada del pipeline de tarifas:  npm run etl:tarifas
 *
 * Variables (.env):
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY ... destino de la carga
 *   ETL_API_URL ..... API del catálogo (por defecto, el backend en Azure)
 *   ETL_ARCHIVO_LEGADO ... CSV del channel manager
 *                          (por defecto data/legado/tarifas-channel-manager.csv)
 *
 * Carga en las tablas propias del pipeline (migración 202612200001) y publica
 * `pipeline.completado` en eventos_log, el registro de eventos que ya muestra
 * el panel de administración.
 */
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ejecutarPipelineTarifas } from './tarifas/pipeline';

const API_POR_DEFECTO =
  'https://alojamiento-karol-puce-c7dcf7f9fhcncrak.spaincentral-01.azurewebsites.net';

function requerida(nombre: string): string {
  const valor = process.env[nombre]?.trim();
  if (!valor) throw new Error(`Falta la variable ${nombre} en el archivo .env.`);
  return valor;
}

async function main(): Promise<void> {
  const supabase = createClient(
    requerida('SUPABASE_URL'),
    requerida('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const archivo =
    process.env.ETL_ARCHIVO_LEGADO?.trim() ||
    join(process.cwd(), 'data', 'legado', 'tarifas-channel-manager.csv');

  const resumen = await ejecutarPipelineTarifas({
    ejecucionId: randomUUID(),
    hoy: new Date().toISOString().slice(0, 10),
    apiBaseUrl: process.env.ETL_API_URL?.trim() || API_POR_DEFECTO,
    leerArchivoLegado: () => readFile(archivo, 'utf8'),
    log: (mensaje) => console.log(`[ETL] ${mensaje}`),

    iniciarEjecucion: async (ejecucionId, inicio) => {
      const { error } = await supabase.from('etl_ejecuciones').insert({
        id: ejecucionId,
        pipeline: 'tarifas',
        estado: 'EN_CURSO',
        inicio,
      });
      if (error) {
        throw new Error(
          `No se pudo registrar la ejecución (¿aplicaste la migración 202612200001?): ${error.message}`,
        );
      }
    },

    cargarTarifas: async (tarifas, ejecucionId) => {
      if (tarifas.length === 0) return;
      const { error } = await supabase.from('etl_tarifas_canonicas').upsert(
        tarifas.map((t) => ({
          codigo_integracion: t.codigoIntegracion,
          tipo_habitacion_codigo: t.tipoHabitacionCodigo,
          fuente: t.fuente,
          ciudad: t.ciudad,
          precio_noche: t.precioNoche,
          moneda: t.moneda,
          vigente_desde: t.vigenteDesde,
          ultima_ejecucion_id: ejecucionId,
          actualizado_en: new Date().toISOString(),
        })),
        { onConflict: 'codigo_integracion,tipo_habitacion_codigo,fuente' },
      );
      if (error) throw new Error(`No se pudieron cargar las tarifas: ${error.message}`);
    },

    guardarDeadLetter: async (rechazados, ejecucionId) => {
      const { error } = await supabase.from('etl_dead_letter').insert(
        rechazados.map((r) => ({
          ejecucion_id: ejecucionId,
          fuente: r.fuente,
          linea: r.linea,
          dimension: r.dimension,
          motivo: r.motivo,
          registro_original: r.original,
        })),
      );
      if (error) throw new Error(`No se pudo guardar la dead-letter: ${error.message}`);
    },

    finalizarEjecucion: async (r) => {
      const { error } = await supabase
        .from('etl_ejecuciones')
        .update({
          estado: 'COMPLETADA',
          fin: r.fin,
          leidos_api: r.leidos.api,
          leidos_legado: r.leidos.legado,
          cargados: r.cargados,
          rechazados: r.rechazados,
          por_dimension: r.porDimension,
        })
        .eq('id', r.ejecucionId);
      if (error) throw new Error(`No se pudo cerrar la ejecución: ${error.message}`);
    },

    marcarFallida: async (ejecucionId, mensaje) => {
      await supabase
        .from('etl_ejecuciones')
        .update({ estado: 'FALLIDA', fin: new Date().toISOString(), error: mensaje.slice(0, 500) })
        .eq('id', ejecucionId);
    },

    publicarEvento: async (tipo, r) => {
      const { error } = await supabase.from('eventos_log').insert({
        tipo_evento: 'PipelineCompletadoEvent',
        payload: {
          eventId: randomUUID(),
          type: tipo,
          occurredAt: new Date().toISOString(),
          data: r,
        },
      });
      if (error) throw new Error(`No se pudo publicar ${tipo}: ${error.message}`);
    },
  });

  console.log('[ETL] Resumen:', JSON.stringify(resumen, null, 2));
  if (resumen.rechazados > 0) {
    // Alerta (Semana 14): la dead-letter se revisa a mano, no se ignora.
    console.warn(
      `[ETL] ALERTA: ${resumen.rechazados} registro(s) en la dead-letter. Revisa la vista v_etl_dead_letter_ultima en Supabase.`,
    );
  }
}

void main().catch((error: unknown) => {
  console.error('[ETL] El pipeline falló:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
