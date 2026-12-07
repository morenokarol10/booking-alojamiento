/**
 * Modelos de la app y normalizadores tolerantes (guía RDA3 §4.1).
 * TypeScript no valida en tiempo de ejecución lo que llega del servidor:
 * todo pasa por estas funciones, que nunca lanzan ni inventan valores.
 */

export type Json = Record<string, unknown>;

export interface ServicioItem {
  id: string;
  nombre: string;
  precio: number | null; // null = "Precio no disponible" (no se inventa)
  imagenUrl: string | null;
  cuposDisponibles: number | null; // null = el backend no informa habitaciones
  proveedor: string | null;
  ciudad: string | null;
  tipo: string | null;
}

export interface TipoHabitacion {
  codigo: string;
  nombre: string;
  descripcion: string | null;
  cantidad: number | null;
  camas: number | null;
  descripcionCamas: string | null;
  capacidadAdultos: number | null;
  precioNoche: number | null;
}

export interface AlojamientoDetalle extends ServicioItem {
  codigoIntegracion: string | null;
  descripcion: string | null;
  direccion: string | null;
  moneda: string;
  servicios: string[];
  politicaCancelacion: string | null;
  imagenes: string[];
  tiposHabitacion: TipoHabitacion[];
}

export interface Cotizacion {
  cotizacionId: string;
  estaDisponible: boolean;
  habitacionesRemanentes: number | null;
  noches: number | null;
  precioNoche: number | null;
  subtotal: number | null;
  ivaPorcentaje: number | null;
  ivaValor: number | null;
  tasaMunicipal: number | null;
  total: number;
  moneda: string;
  validaHasta: string | null;
  politica: string | null;
}

export interface Reserva {
  id: string;
  alojamientoId: string | null;
  alojamientoNombre: string | null;
  ciudad: string | null;
  fechaCheckin: string;
  fechaCheckout: string;
  numHuespedes: number | null;
  cantidadHabitaciones: number | null;
  tipoHabitacionNombre: string | null;
  precioTotal: number | null;
  moneda: string;
  estado: string; // 'confirmada' | 'cancelada' | 'pendiente' | otro que mande el backend
  estadoIntegracion: string | null; // 'CONFIRMED' | 'CHECKED_IN' | 'CHECKED_OUT' | …
  externalOrderId: string | null; // con valor = reserva hecha en Booking
  montoReembolsado: number | null;
  porcentajeReembolso: number | null;
  habitaciones: string[];
  createdAt: string | null;
}

export interface Usuario {
  id: string;
  email: string;
  nombre: string | null;
  rol: string | null;
}

export const esObjeto = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Primer valor no vacío entre `keys`, como texto. Ignora objetos y arrays. */
export function primerTexto(raw: Json, keys: string[]): string | null {
  for (const k of keys) {
    const v = raw[k];
    if (v === null || v === undefined || typeof v === 'object') continue;
    const s = String(v).trim();
    if (s) return s;
  }
  return null;
}

/** Número desde 45, "45.00", "$1,250.50" o {total|amount|...}. null si no se puede. */
export function aNumero(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const n = parseFloat(v.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  if (esObjeto(v)) {
    for (const k of ['total', 'amount', 'adult', 'value', 'precio', 'price']) {
      const n = aNumero(v[k]);
      if (n !== null) return n;
    }
  }
  return null;
}

/** Primer número válido entre `keys`. */
function primerNumero(raw: Json, keys: string[]): number | null {
  for (const k of keys) {
    const n = aNumero(raw[k]);
    if (n !== null) return n;
  }
  return null;
}

/** Array de objetos desde `[...]`, `{data: [...]}`, `{items: [...]}` o `{results: [...]}`. */
export function extraerLista(data: unknown): Json[] {
  const lista = esObjeto(data)
    ? (data.data ?? data.items ?? data.results ?? data.content)
    : data;
  return Array.isArray(lista) ? lista.filter(esObjeto) : [];
}

/** Objeto desde `{...}` o `{data: {...}}`. */
export function extraerObjeto(data: unknown): Json {
  if (esObjeto(data) && esObjeto(data.data)) return data.data;
  return esObjeto(data) ? data : {};
}

/** Lista de textos desde un array o desde un texto JSON ("[\"https://…\"]"). */
function listaDeTextos(v: unknown): string[] {
  let lista: unknown = v;
  if (typeof v === 'string') {
    try {
      lista = JSON.parse(v);
    } catch {
      lista = v ? [v] : [];
    }
  }
  if (!Array.isArray(lista)) return [];
  return lista
    .map((item: unknown) =>
      esObjeto(item) ? primerTexto(item, ['url', 'nombre', 'name']) : item,
    )
    .filter((item): item is string => typeof item === 'string' && item !== '');
}

export function normalizarServicioItem(raw: Json): ServicioItem {
  // 1. Identificador tolerante (numérico o texto)
  const id =
    primerTexto(raw, [
      'id',
      '_id',
      'alojamiento_id',
      'alojamientoId',
      'auto_id',
      'atraccion_id',
      'offer_id',
    ]) ?? '';

  // 2. Precio tolerante (número, texto u objeto). precioBaseNoche es el de esta API.
  const precio = aNumero(
    raw.precioBaseNoche ??
      raw.precio_base_noche ??
      raw.precioPorNoche ??
      raw.precio ??
      raw.price ??
      raw.precio_por_noche ??
      raw.tarifa,
  );

  // 3. Foto: lista de textos, lista de objetos {url} o campo directo
  const fotos = listaDeTextos(raw.imagenes ?? raw.fotos ?? raw.photos);
  const foto =
    fotos[0] ??
    primerTexto(raw, ['foto_url', 'imagen_url', 'image_url', 'imagen', 'image']);

  // 4. Proveedor: objeto {nombre|name} o texto plano
  const prov = raw.proveedor;
  const proveedor = esObjeto(prov)
    ? primerTexto(prov, ['nombre', 'name'])
    : primerTexto(raw, ['proveedor', 'proveedor_nombre', 'company']);

  const cupos = aNumero(
    raw.habitacionesDisponibles ??
      raw.habitaciones_disponibles ??
      raw.cupos_disponibles ??
      raw.stock,
  );

  return {
    id,
    nombre:
      primerTexto(raw, ['nombre', 'name', 'titulo', 'title']) ??
      'Alojamiento sin nombre',
    precio: precio !== null && precio > 0 ? precio : null,
    imagenUrl: foto && foto.startsWith('http') ? foto : null,
    cuposDisponibles: cupos !== null ? Math.round(cupos) : null,
    proveedor,
    ciudad: primerTexto(raw, ['ciudad', 'destino', 'city']),
    tipo: primerTexto(raw, ['tipo', 'tipoPropiedad', 'type']),
  };
}

function normalizarTipoHabitacion(raw: Json): TipoHabitacion | null {
  const codigo = primerTexto(raw, ['codigo', 'code', 'tipoHabitacionCodigo']);
  if (!codigo) return null;
  return {
    codigo,
    nombre: primerTexto(raw, ['nombre', 'name']) ?? codigo,
    descripcion: primerTexto(raw, ['descripcion', 'description']),
    cantidad: primerNumero(raw, ['cantidad', 'habitacionesTotales', 'habitaciones_totales']),
    camas: primerNumero(raw, ['camas', 'numero_camas', 'numeroCamas']),
    descripcionCamas: primerTexto(raw, ['descripcionCamas', 'descripcion_camas']),
    capacidadAdultos: primerNumero(raw, [
      'capacidadAdultos',
      'capacidad_adultos',
      'capacidadMaxima',
      'capacidad_maxima',
    ]),
    precioNoche: primerNumero(raw, ['precioNoche', 'precio_noche', 'precioBaseNoche']),
  };
}

export function normalizarAlojamientoDetalle(raw: Json): AlojamientoDetalle {
  const base = normalizarServicioItem(raw);
  const tipos = Array.isArray(raw.tiposHabitacion)
    ? raw.tiposHabitacion.filter(esObjeto)
    : [];
  return {
    ...base,
    codigoIntegracion: primerTexto(raw, ['codigoIntegracion', 'codigo_integracion']),
    descripcion: primerTexto(raw, ['descripcion', 'description']),
    direccion: primerTexto(raw, ['direccion', 'address']),
    moneda: primerTexto(raw, ['moneda', 'currency']) ?? 'USD',
    servicios: listaDeTextos(raw.servicios ?? raw.amenidades),
    politicaCancelacion: primerTexto(raw, ['politicaCancelacion', 'politica_cancelacion']),
    imagenes: listaDeTextos(raw.imagenes ?? raw.fotos).filter((url) =>
      url.startsWith('http'),
    ),
    tiposHabitacion: tipos
      .map(normalizarTipoHabitacion)
      .filter((tipo): tipo is TipoHabitacion => tipo !== null),
  };
}

/** Habitaciones libres por tipo, desde GET /api/v2/alojamientos/{codigo}/availability. */
export function normalizarDisponibilidad(data: unknown): Record<string, number | null> {
  const tipos = esObjeto(data) && Array.isArray(data.tipos) ? data.tipos.filter(esObjeto) : [];
  const resultado: Record<string, number | null> = {};
  for (const tipo of tipos) {
    const codigo = primerTexto(tipo, ['codigo']);
    if (codigo) {
      resultado[codigo] = primerNumero(tipo, [
        'available_rooms',
        'habitacionesDisponibles',
        'disponibles',
      ]);
    }
  }
  return resultado;
}

/** Cotización de POST /api/v2/alojamientos/availability. null si no trae id ni total. */
export function normalizarCotizacion(data: unknown): Cotizacion | null {
  if (!esObjeto(data)) return null;
  const desglose = esObjeto(data.desglosePrecio) ? data.desglosePrecio : {};
  const politica = esObjeto(data.politicaCancelacion)
    ? primerTexto(data.politicaCancelacion, ['descripcion'])
    : primerTexto(data, ['politicaCancelacion']);
  const cotizacionId = primerTexto(data, ['cotizacionId', 'quoteId']);
  const total = aNumero(data.precioTotalCotizado ?? desglose.totalPagar);
  if (!cotizacionId || total === null) return null;
  return {
    cotizacionId,
    estaDisponible: data.estaDisponible !== false,
    habitacionesRemanentes: aNumero(data.habitacionesRemanentes),
    noches: aNumero(data.nochesEstancia),
    precioNoche: aNumero(desglose.precioNoche),
    subtotal: aNumero(desglose.subtotal),
    ivaPorcentaje: aNumero(desglose.ivaPorcentaje),
    ivaValor: aNumero(desglose.ivaValor),
    tasaMunicipal: aNumero(desglose.tasaMunicipal),
    total,
    moneda: primerTexto(data, ['currency', 'moneda']) ?? 'USD',
    validaHasta: primerTexto(data, ['tarifaValidaHasta']),
    politica,
  };
}

export function normalizarReserva(raw: Json): Reserva {
  const alojamiento = esObjeto(raw.alojamiento) ? raw.alojamiento : {};
  const habitaciones = Array.isArray(raw.habitacionesAsignadas)
    ? raw.habitacionesAsignadas
        .filter(esObjeto)
        .map((h) => primerTexto(h, ['codigo']))
        .filter((codigo): codigo is string => codigo !== null)
    : [];
  return {
    id: primerTexto(raw, ['id', 'reservaId', 'orderId']) ?? '',
    alojamientoId: primerTexto(raw, ['alojamientoId', 'alojamiento_id']) ?? primerTexto(alojamiento, ['id']),
    alojamientoNombre: primerTexto(alojamiento, ['nombre']) ?? primerTexto(raw, ['alojamientoNombre']),
    ciudad: primerTexto(alojamiento, ['ciudad']),
    fechaCheckin: primerTexto(raw, ['fechaCheckin', 'fecha_checkin', 'checkin']) ?? '',
    fechaCheckout: primerTexto(raw, ['fechaCheckout', 'fecha_checkout', 'checkout']) ?? '',
    numHuespedes: aNumero(raw.numHuespedes),
    cantidadHabitaciones: aNumero(raw.cantidadHabitaciones),
    tipoHabitacionNombre: primerTexto(raw, ['tipoHabitacionNombre', 'tipoHabitacionCodigo']),
    precioTotal: aNumero(raw.precioTotal ?? raw.total),
    moneda: primerTexto(raw, ['moneda', 'currency']) ?? 'USD',
    estado: (primerTexto(raw, ['estado', 'status']) ?? 'desconocido').toLowerCase(),
    estadoIntegracion: primerTexto(raw, ['estadoIntegracion', 'estado_integracion'])?.toUpperCase() ?? null,
    externalOrderId: primerTexto(raw, ['externalOrderId', 'external_order_id']),
    montoReembolsado: aNumero(raw.montoReembolsado),
    porcentajeReembolso: aNumero(raw.porcentajeReembolso),
    habitaciones,
    createdAt: primerTexto(raw, ['createdAt', 'created_at']),
  };
}

export function normalizarUsuario(raw: unknown): Usuario | null {
  if (!esObjeto(raw)) return null;
  const id = primerTexto(raw, ['id']);
  const email = primerTexto(raw, ['email']);
  if (!id || !email) return null;
  return {
    id,
    email,
    nombre: primerTexto(raw, ['fullName', 'full_name', 'nombre']),
    rol: primerTexto(raw, ['role', 'rol']),
  };
}
