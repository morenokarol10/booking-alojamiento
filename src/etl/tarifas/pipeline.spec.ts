import { validarCalidad } from './calidad';
import {
  decimalLegado,
  fechaLegado,
  normalizarCodigo,
  transformarCatalogoApi,
  transformarCsvLegado,
} from './extraer-transformar';
import { claveNatural } from './modelo-canonico';
import { ejecutarPipelineTarifas } from './pipeline';

const HOY = '2026-12-07';

const catalogo = [
  {
    codigoIntegracion: 'HTL-QUITO-EC9777C0',
    ciudad: 'Quito',
    moneda: 'USD',
    tiposHabitacion: [{ codigo: 'HABITACION_DOBLE', precioNoche: 50 }],
  },
  {
    codigoIntegracion: 'HTL-CUENCA-F0B9F678',
    ciudad: 'Cuenca',
    moneda: 'USD',
    tiposHabitacion: [
      { codigo: 'HABITACION_DOBLE', precioNoche: 49.5 },
      { codigo: 'HABITACION_SIMPLE', precioNoche: 36 },
    ],
  },
];

const CSV = [
  'codigo_alojamiento;tipo_habitacion;ciudad;precio_noche;moneda;fecha_exportacion',
  'HTL-QUITO-EC9777C0;habitación doble;QUITO ;50,00;USD;05/12/2026', // válido
  'HTL-CUENCA-F0B9F678;HABITACION_DOBLE;Cuenca;49,50;USD;05/12/2026', // válido
  'HTL-CUENCA-F0B9F678;HABITACION_DOBLE;Cuenca;49,50;USD;05/12/2026', // UNICIDAD
  'HTL-CUENCA-F0B9F678;HABITACION_SIMPLE;Cuenca;;USD;05/12/2026', // COMPLETITUD
  'HTL-CUENCA-F0B9F678;HABITACION_SIMPLE;Cuenca;0,01;USD;05/12/2026', // EXACTITUD
  'HTL-QUITO-EC9777C0;HABITACION_DOBLE;Quito;250,00;USD;05/12/2026', // CONSISTENCIA precio
  'HTL-LOJA-00000000;HABITACION_DOBLE;Loja;45,00;USD;05/12/2026', // CONSISTENCIA alojamiento
  'HTL-CUENCA-F0B9F678;HABITACION_SIMPLE;Cuenca;36,00;EUR;05/12/2026', // CONSISTENCIA moneda
  'HTL-CUENCA-F0B9F678;HABITACION_SIMPLE;Cuenca;36,00;USD;15/08/2026', // ACTUALIDAD
  'HTL-CUENCA-F0B9F678;HABITACION_SIMPLE;Cuenca;36,00', // COMPLETITUD (línea incompleta)
].join('\n');

describe('normalización del archivo legado', () => {
  it('convierte decimales con coma y respeta los que usan punto', () => {
    expect(decimalLegado('49,50')).toBe('49.50');
    expect(decimalLegado('1.049,50')).toBe('1049.50');
    expect(decimalLegado('49.5')).toBe('49.50');
    expect(decimalLegado('abc')).toBeUndefined();
  });

  it('convierte dd/mm/aaaa a ISO y rechaza fechas imposibles', () => {
    expect(fechaLegado('05/12/2026')).toBe('2026-12-05');
    expect(fechaLegado('31/02/2026')).toBeUndefined();
    expect(fechaLegado('2026-12-05')).toBeUndefined();
  });

  it('normaliza los códigos de tipo de habitación', () => {
    expect(normalizarCodigo('habitación doble')).toBe('HABITACION_DOBLE');
    expect(normalizarCodigo(' Habitacion Familiar ')).toBe('HABITACION_FAMILIAR');
  });
});

describe('reglas de calidad (cinco dimensiones)', () => {
  const api = validarCalidad(transformarCatalogoApi(catalogo, HOY), HOY);
  const referencia = new Map(api.validos.map((t) => [claveNatural(t), t]));
  const legado = validarCalidad(transformarCsvLegado(CSV), HOY, referencia);

  it('el catálogo de la API pasa completo al modelo canónico', () => {
    expect(api.rechazados).toEqual([]);
    expect(api.validos).toContainEqual({
      fuente: 'API_CATALOGO',
      codigoIntegracion: 'HTL-CUENCA-F0B9F678',
      tipoHabitacionCodigo: 'HABITACION_DOBLE',
      ciudad: 'Cuenca',
      precioNoche: '49.50',
      moneda: 'USD',
      vigenteDesde: HOY,
    });
  });

  it('acepta solo los 2 registros legados correctos y normaliza la ciudad al catálogo', () => {
    expect(legado.validos).toHaveLength(2);
    expect(legado.validos[0]).toMatchObject({
      codigoIntegracion: 'HTL-QUITO-EC9777C0',
      tipoHabitacionCodigo: 'HABITACION_DOBLE',
      ciudad: 'Quito',
      precioNoche: '50.00',
      vigenteDesde: '2026-12-05',
    });
  });

  it('envía cada error a la dead-letter con su dimensión y su línea', () => {
    const porLinea = Object.fromEntries(
      legado.rechazados.map((r) => [r.linea, r.dimension]),
    );
    expect(porLinea).toEqual({
      4: 'UNICIDAD',
      5: 'COMPLETITUD',
      6: 'EXACTITUD',
      7: 'CONSISTENCIA',
      8: 'CONSISTENCIA',
      9: 'CONSISTENCIA',
      10: 'ACTUALIDAD',
      11: 'COMPLETITUD',
    });
    const loja = legado.rechazados.find((r) => r.linea === 8);
    expect(loja?.motivo).toContain('no existe en el catálogo');
    expect(loja?.original).toMatchObject({ codigo_alojamiento: 'HTL-LOJA-00000000' });
  });
});

describe('ejecutarPipelineTarifas', () => {
  function dependencias() {
    const llamadas: string[] = [];
    const deps = {
      ejecucionId: 'ejecucion-1',
      hoy: HOY,
      apiBaseUrl: 'https://api.example.com',
      fetchFn: jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ data: catalogo }),
      }) as unknown as typeof fetch,
      leerArchivoLegado: jest.fn().mockResolvedValue(CSV),
      iniciarEjecucion: jest.fn(() => {
        llamadas.push('iniciar');
        return Promise.resolve();
      }),
      cargarTarifas: jest.fn(() => {
        llamadas.push('cargar');
        return Promise.resolve();
      }),
      guardarDeadLetter: jest.fn(() => {
        llamadas.push('deadLetter');
        return Promise.resolve();
      }),
      finalizarEjecucion: jest.fn(() => {
        llamadas.push('finalizar');
        return Promise.resolve();
      }),
      marcarFallida: jest.fn(() => Promise.resolve()),
      publicarEvento: jest.fn(() => {
        llamadas.push('evento');
        return Promise.resolve();
      }),
    };
    return { deps, llamadas };
  }

  it('extrae por la API, carga, guarda la dead-letter y publica pipeline.completado al final', async () => {
    const { deps, llamadas } = dependencias();
    const resumen = await ejecutarPipelineTarifas(deps);

    expect(deps.fetchFn).toHaveBeenCalledWith(
      new URL('/api/v1/alojamientos', 'https://api.example.com'),
      expect.anything(),
    );
    expect(llamadas).toEqual(['iniciar', 'cargar', 'deadLetter', 'finalizar', 'evento']);
    expect(resumen).toMatchObject({
      ejecucionId: 'ejecucion-1',
      leidos: { api: 3, legado: 10 },
      cargados: 5,
      rechazados: 8,
      porDimension: {
        UNICIDAD: 1,
        COMPLETITUD: 2,
        EXACTITUD: 1,
        CONSISTENCIA: 3,
        ACTUALIDAD: 1,
      },
    });
    expect(deps.publicarEvento).toHaveBeenCalledWith('pipeline.completado', resumen);
  });

  it('si la API falla, marca la ejecución como FALLIDA y no publica ningún evento', async () => {
    const { deps } = dependencias();
    deps.fetchFn = jest
      .fn()
      .mockResolvedValue({ ok: false, status: 503 }) as unknown as typeof fetch;

    await expect(ejecutarPipelineTarifas(deps)).rejects.toThrow('HTTP 503');
    expect(deps.marcarFallida).toHaveBeenCalledWith(
      'ejecucion-1',
      'La API del catálogo respondió HTTP 503.',
    );
    expect(deps.cargarTarifas).not.toHaveBeenCalled();
    expect(deps.publicarEvento).not.toHaveBeenCalled();
  });
});
