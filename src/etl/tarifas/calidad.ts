/**
 * Reglas de CALIDAD de datos (Semana 14.4): las cinco dimensiones clásicas.
 *
 *  COMPLETITUD .. faltan campos obligatorios o la línea está mal formada.
 *  EXACTITUD .... el valor no puede ser real: precio <= 0, menor a 1.00 o
 *                 mayor a 5000.00; fecha en el futuro.
 *  CONSISTENCIA . el dato contradice al catálogo (fuente de verdad): el
 *                 alojamiento o el tipo de habitación no existen, la moneda
 *                 es otra, o el precio difiere más de 30 %.
 *  ACTUALIDAD ... la exportación del legado tiene más de 30 días.
 *  UNICIDAD ..... la misma clave natural aparece dos veces en la fuente.
 *
 * Un registro que falla NO detiene el pipeline ni se descarta en silencio:
 * va a la dead-letter con la dimensión y el motivo exactos.
 */
import {
  CandidatoTarifa,
  claveNatural,
  RegistroRechazado,
  TarifaCanonica,
} from './modelo-canonico';

export const REGLAS = {
  precioMinimo: 1,
  precioMaximo: 5000,
  desviacionMaxima: 0.3, // 30 % respecto del catálogo
  antiguedadMaximaDias: 30,
};

export interface ResultadoCalidad {
  validos: TarifaCanonica[];
  rechazados: RegistroRechazado[];
}

const CAMPOS_OBLIGATORIOS: (keyof TarifaCanonica)[] = [
  'codigoIntegracion',
  'tipoHabitacionCodigo',
  'ciudad',
  'precioNoche',
  'moneda',
  'vigenteDesde',
];

/**
 * @param referencia catálogo ya validado (clave natural → tarifa de la API),
 *   que es la fuente de verdad para revisar la consistencia del legado.
 */
export function validarCalidad(
  candidatos: CandidatoTarifa[],
  hoy: string,
  referencia?: Map<string, TarifaCanonica>,
): ResultadoCalidad {
  const validos: TarifaCanonica[] = [];
  const rechazados: RegistroRechazado[] = [];
  const vistos = new Set<string>();
  const alojamientosConocidos = referencia
    ? new Set([...referencia.values()].map((t) => t.codigoIntegracion))
    : undefined;

  for (const candidato of candidatos) {
    const rechazar = (dimension: RegistroRechazado['dimension'], motivo: string) =>
      rechazados.push({
        fuente: candidato.tarifa.fuente,
        linea: candidato.linea,
        dimension,
        motivo,
        original: candidato.original,
      });
    const t = candidato.tarifa;

    // 1. Completitud
    const faltantes = CAMPOS_OBLIGATORIOS.filter((campo) => !t[campo]);
    if (faltantes.length > 0) {
      rechazar('COMPLETITUD', `Faltan o no se pudieron leer: ${faltantes.join(', ')}.`);
      continue;
    }
    const tarifa = t as TarifaCanonica;
    const precio = Number(tarifa.precioNoche);

    // 2. Exactitud
    if (precio < REGLAS.precioMinimo || precio > REGLAS.precioMaximo) {
      rechazar(
        'EXACTITUD',
        `Precio ${tarifa.precioNoche} fuera del rango razonable (${REGLAS.precioMinimo.toFixed(2)}–${REGLAS.precioMaximo.toFixed(2)}).`,
      );
      continue;
    }
    if (tarifa.vigenteDesde > hoy) {
      rechazar('EXACTITUD', `La fecha ${tarifa.vigenteDesde} está en el futuro.`);
      continue;
    }

    // 3. Actualidad
    const dias = diasEntre(tarifa.vigenteDesde, hoy);
    if (dias > REGLAS.antiguedadMaximaDias) {
      rechazar(
        'ACTUALIDAD',
        `La exportación tiene ${dias} días; el máximo aceptado es ${REGLAS.antiguedadMaximaDias}.`,
      );
      continue;
    }

    // 4. Consistencia contra el catálogo (solo para fuentes externas)
    const clave = claveNatural(tarifa);
    if (referencia) {
      const oficial = referencia.get(clave);
      if (!alojamientosConocidos?.has(tarifa.codigoIntegracion)) {
        rechazar('CONSISTENCIA', `El alojamiento ${tarifa.codigoIntegracion} no existe en el catálogo.`);
        continue;
      }
      if (!oficial) {
        rechazar(
          'CONSISTENCIA',
          `El tipo ${tarifa.tipoHabitacionCodigo} no existe en ${tarifa.codigoIntegracion}.`,
        );
        continue;
      }
      if (oficial.moneda !== tarifa.moneda) {
        rechazar('CONSISTENCIA', `Moneda ${tarifa.moneda}; el catálogo usa ${oficial.moneda}.`);
        continue;
      }
      const precioOficial = Number(oficial.precioNoche);
      const desviacion = Math.abs(precio - precioOficial) / precioOficial;
      if (desviacion > REGLAS.desviacionMaxima) {
        rechazar(
          'CONSISTENCIA',
          `Precio ${tarifa.precioNoche} difiere ${Math.round(desviacion * 100)} % del catálogo (${oficial.precioNoche}).`,
        );
        continue;
      }
      // La ciudad canónica es la del catálogo ("QUITO " → "Quito").
      tarifa.ciudad = oficial.ciudad;
    }

    // 5. Unicidad por clave natural dentro de la misma fuente
    if (vistos.has(clave)) {
      rechazar('UNICIDAD', `Registro duplicado para ${clave}.`);
      continue;
    }
    vistos.add(clave);
    validos.push(tarifa);
  }

  return { validos, rechazados };
}

function diasEntre(desde: string, hasta: string): number {
  const ms = Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`);
  return Math.floor(ms / 86_400_000);
}
