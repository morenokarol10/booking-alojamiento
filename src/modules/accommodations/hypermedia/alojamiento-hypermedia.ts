/**
 * Interoperabilidad semántica y de navegación (Semana 12).
 *
 * El mismo alojamiento se puede pedir en tres representaciones con la
 * cabecera Accept (negociación de contenido HTTP). La respuesta JSON de
 * siempre NO cambia: los consumidores actuales (web, app, panel) no notan nada.
 *
 *  - application/json ...... formato propio de la API (por defecto).
 *  - application/ld+json ... JSON-LD con el vocabulario de schema.org
 *                            (Hotel / Accommodation, PostalAddress,
 *                            GeoCoordinates, Offer): cualquier sistema que
 *                            conozca schema.org entiende el significado de
 *                            cada campo sin leer nuestra documentación.
 *  - application/hal+json .. HAL: el recurso trae `_links` a las acciones
 *                            siguientes (disponibilidad, cotizar, reservar),
 *                            así el cliente navega sin construir URLs a mano.
 *
 * Decisión de precisión: los precios en JSON-LD van como texto decimal con
 * 2 cifras ("66.00") y con `priceCurrency` ISO 4217, para no perder
 * precisión al cruzar sistemas (Semana 12, fallos semánticos).
 */
import type {
  AlojamientoEntity,
  AlojamientoTipoHabitacionEntity,
} from '../entities/alojamiento.entity';

export type FormatoRepresentacion = 'json' | 'ld+json' | 'hal+json';

export const MEDIA_TYPES: Record<FormatoRepresentacion, string> = {
  json: 'application/json',
  'ld+json': 'application/ld+json',
  'hal+json': 'application/hal+json',
};

const API_V1 = '/api/v1/alojamientos';

/**
 * Elige la representación según Accept, respetando los pesos q.
 * Ante empate o si el cliente no pide nada especial, gana JSON normal.
 */
export function negociarFormato(accept?: string | null): FormatoRepresentacion {
  if (!accept) return 'json';
  let elegido: FormatoRepresentacion = 'json';
  let mejorPeso = -1;

  for (const parte of accept.split(',')) {
    const [tipoCrudo, ...parametros] = parte.trim().split(';');
    const tipo = tipoCrudo.trim().toLowerCase();
    const q = parametros
      .map((p) => p.trim().toLowerCase())
      .find((p) => p.startsWith('q='));
    const peso = q ? Number(q.slice(2)) : 1;
    if (!Number.isFinite(peso) || peso <= 0) continue;

    let formato: FormatoRepresentacion | null = null;
    if (tipo === MEDIA_TYPES['ld+json']) formato = 'ld+json';
    else if (tipo === MEDIA_TYPES['hal+json']) formato = 'hal+json';
    else if (tipo === 'application/json' || tipo === '*/*') formato = 'json';
    if (!formato) continue;

    // Gana el peso mayor; con el mismo peso, un formato pedido de forma
    // explícita (ld+json o hal+json) gana a JSON genérico o */*.
    if (
      peso > mejorPeso ||
      (peso === mejorPeso && elegido === 'json' && formato !== 'json')
    ) {
      elegido = formato;
      mejorPeso = peso;
    }
  }
  return elegido;
}

/** URL pública base, respetando el proxy de Azure (x-forwarded-proto). */
export function baseUrlDesde(headers: Record<string, unknown>): string {
  const configurada = process.env.PUBLIC_BASE_URL?.trim();
  if (configurada) return configurada.replace(/\/+$/, '');
  const proto = primerValor(headers['x-forwarded-proto']) ?? 'https';
  const host =
    primerValor(headers['x-forwarded-host']) ??
    primerValor(headers.host) ??
    'localhost';
  return `${proto}://${host}`;
}

function primerValor(valor: unknown): string | undefined {
  const texto = Array.isArray(valor) ? valor[0] : valor;
  if (typeof texto !== 'string' || !texto.trim()) return undefined;
  return texto.split(',')[0].trim();
}

const TIPO_SCHEMA_ORG: Record<string, string> = {
  hotel: 'Hotel',
  departamento: 'Accommodation',
  villa: 'Accommodation',
};

const decimal = (valor: number) => valor.toFixed(2);

/** Alojamiento como JSON-LD de schema.org. */
export function toJsonLd(
  alojamiento: AlojamientoEntity,
  baseUrl: string,
): Record<string, unknown> {
  const url = `${baseUrl}${API_V1}/${alojamiento.id}`;
  return {
    '@context': 'https://schema.org',
    '@type': TIPO_SCHEMA_ORG[alojamiento.tipo] ?? 'LodgingBusiness',
    '@id': url,
    url,
    identifier: alojamiento.codigoIntegracion ?? alojamiento.id,
    name: alojamiento.nombre,
    ...(alojamiento.descripcion ? { description: alojamiento.descripcion } : {}),
    address: {
      '@type': 'PostalAddress',
      streetAddress: alojamiento.direccion,
      addressLocality: alojamiento.ciudad,
      addressCountry: 'EC',
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: alojamiento.coordenadas.latitud,
      longitude: alojamiento.coordenadas.longitud,
    },
    image: alojamiento.imagenes,
    maximumAttendeeCapacity: alojamiento.capacidadMaxima,
    amenityFeature: alojamiento.servicios.map((servicio) => ({
      '@type': 'LocationFeatureSpecification',
      name: servicio,
      value: true,
    })),
    makesOffer: ofertas(alojamiento),
  };
}

function ofertas(alojamiento: AlojamientoEntity): Record<string, unknown>[] {
  if (alojamiento.tiposHabitacion.length === 0) {
    return [
      oferta(alojamiento.nombre, alojamiento.precioBaseNoche, alojamiento.moneda, {
        '@type': 'Accommodation',
        name: alojamiento.nombre,
        occupancy: maxOcupacion(alojamiento.capacidadMaxima),
      }),
    ];
  }
  return alojamiento.tiposHabitacion.map((tipo) =>
    oferta(tipo.nombre, tipo.precioNoche, alojamiento.moneda, habitacion(tipo)),
  );
}

function oferta(
  nombre: string,
  precio: number,
  moneda: string,
  itemOffered: Record<string, unknown>,
): Record<string, unknown> {
  return {
    '@type': 'Offer',
    name: nombre,
    price: decimal(precio),
    priceCurrency: moneda,
    priceSpecification: {
      '@type': 'UnitPriceSpecification',
      price: decimal(precio),
      priceCurrency: moneda,
      unitText: 'noche',
      valueAddedTaxIncluded: false,
    },
    itemOffered,
  };
}

function habitacion(tipo: AlojamientoTipoHabitacionEntity): Record<string, unknown> {
  return {
    '@type': 'HotelRoom',
    identifier: tipo.codigo,
    name: tipo.nombre,
    ...(tipo.descripcion ? { description: tipo.descripcion } : {}),
    bed: {
      '@type': 'BedDetails',
      numberOfBeds: tipo.camas,
      ...(tipo.descripcionCamas ? { typeOfBed: tipo.descripcionCamas } : {}),
    },
    occupancy: maxOcupacion(tipo.capacidadAdultos),
  };
}

function maxOcupacion(personas: number): Record<string, unknown> {
  return { '@type': 'QuantitativeValue', maxValue: personas, unitText: 'personas' };
}

/** Enlaces HAL de un alojamiento: lo que el cliente puede hacer a continuación. */
function enlaces(alojamiento: AlojamientoEntity): Record<string, unknown> {
  const links: Record<string, unknown> = {
    self: { href: `${API_V1}/${alojamiento.id}` },
    collection: { href: API_V1 },
    cotizar: {
      href: '/api/v2/alojamientos/availability',
      title: 'POST: precio exacto con impuestos (cotizacionId)',
    },
    reservar: {
      href: '/api/v1/reservas',
      title: 'POST con JWT e Idempotency-Key',
    },
  };
  if (alojamiento.codigoIntegracion) {
    links.disponibilidad = {
      href: `/api/v2/alojamientos/${encodeURIComponent(alojamiento.codigoIntegracion)}/availability{?checkin,checkout}`,
      templated: true,
    };
  }
  return links;
}

/** Alojamiento como recurso HAL. */
export function toHal(alojamiento: AlojamientoEntity): Record<string, unknown> {
  const { tiposHabitacion, ...campos } = alojamiento;
  return {
    ...campos,
    _links: enlaces(alojamiento),
    _embedded: { tiposHabitacion },
  };
}

/** Colección de alojamientos como HAL. */
export function toHalColeccion(
  alojamientos: AlojamientoEntity[],
  selfHref: string,
): Record<string, unknown> {
  return {
    total: alojamientos.length,
    _links: { self: { href: selfHref } },
    _embedded: { alojamientos: alojamientos.map(toHal) },
  };
}

/** Colección como JSON-LD (ItemList de schema.org). */
export function toJsonLdColeccion(
  alojamientos: AlojamientoEntity[],
  baseUrl: string,
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: alojamientos.length,
    itemListElement: alojamientos.map((alojamiento, indice) => {
      const item = toJsonLd(alojamiento, baseUrl);
      delete item['@context']; // el contexto ya está en la lista
      return { '@type': 'ListItem', position: indice + 1, item };
    }),
  };
}
