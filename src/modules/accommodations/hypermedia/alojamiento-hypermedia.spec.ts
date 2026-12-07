import type { AlojamientoEntity } from '../entities/alojamiento.entity';
import {
  baseUrlDesde,
  negociarFormato,
  toHal,
  toHalColeccion,
  toJsonLd,
  toJsonLdColeccion,
} from './alojamiento-hypermedia';

const alojamiento: AlojamientoEntity = {
  id: '9b2f6a52-4f0e-4c7a-9d6e-2f1a3b4c5d6e',
  proveedorId: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  codigoIntegracion: 'HTL-QUITO-001',
  nombre: 'Suite Familiar Quito',
  descripcion: 'Cerca del Centro Histórico.',
  tipo: 'hotel',
  ciudad: 'Quito',
  direccion: 'Centro Histórico, Quito, Ecuador',
  coordenadas: { latitud: -0.2202, longitud: -78.5123 },
  precioBaseNoche: 85.5,
  moneda: 'USD',
  capacidadMaxima: 4,
  habitacionesDisponibles: 2,
  tiposHabitacion: [
    {
      codigo: 'HABITACION_DOBLE',
      nombre: 'Habitación doble',
      descripcion: null,
      cantidad: 2,
      camas: 2,
      descripcionCamas: '2 camas individuales',
      capacidadAdultos: 2,
      precioNoche: 66,
    },
  ],
  servicios: ['wifi', 'desayuno'],
  politicaCancelacion: null,
  imagenes: ['https://example.com/foto.jpg'],
  createdAt: '2026-11-01T10:00:00.000Z',
};

describe('negociarFormato (Accept)', () => {
  it.each([
    [undefined, 'json'],
    ['', 'json'],
    ['application/json, text/plain, */*', 'json'],
    ['text/html,application/xhtml+xml,*/*;q=0.8', 'json'],
    ['application/ld+json', 'ld+json'],
    ['application/hal+json', 'hal+json'],
    ['application/ld+json, application/json', 'ld+json'],
    ['application/ld+json;q=0.5, application/json', 'json'],
    ['application/hal+json;q=0, application/json', 'json'],
    ['APPLICATION/HAL+JSON', 'hal+json'],
  ])('Accept %p → %s', (accept: string | undefined, esperado: string) => {
    expect(negociarFormato(accept)).toBe(esperado);
  });
});

describe('toJsonLd (schema.org)', () => {
  const ld = toJsonLd(alojamiento, 'https://api.example.com');

  it('declara el contexto y el tipo de schema.org', () => {
    expect(ld['@context']).toBe('https://schema.org');
    expect(ld['@type']).toBe('Hotel');
    expect(ld['@id']).toBe(
      'https://api.example.com/api/v1/alojamientos/9b2f6a52-4f0e-4c7a-9d6e-2f1a3b4c5d6e',
    );
    expect(ld.identifier).toBe('HTL-QUITO-001');
  });

  it('usa los tipos estándar de dirección y coordenadas', () => {
    expect(ld.address).toEqual({
      '@type': 'PostalAddress',
      streetAddress: 'Centro Histórico, Quito, Ecuador',
      addressLocality: 'Quito',
      addressCountry: 'EC',
    });
    expect(ld.geo).toEqual({
      '@type': 'GeoCoordinates',
      latitude: -0.2202,
      longitude: -78.5123,
    });
  });

  it('expresa el precio como texto decimal con su moneda ISO 4217', () => {
    const [oferta] = ld.makesOffer as Record<string, unknown>[];
    expect(oferta).toMatchObject({
      '@type': 'Offer',
      price: '66.00',
      priceCurrency: 'USD',
      itemOffered: {
        '@type': 'HotelRoom',
        identifier: 'HABITACION_DOBLE',
        bed: { '@type': 'BedDetails', numberOfBeds: 2 },
        occupancy: { '@type': 'QuantitativeValue', maxValue: 2 },
      },
    });
  });

  it('usa Accommodation para tipos que no son hotel', () => {
    expect(
      toJsonLd({ ...alojamiento, tipo: 'villa' }, 'https://api.example.com')[
        '@type'
      ],
    ).toBe('Accommodation');
  });

  it('una lista es un ItemList con un solo @context', () => {
    const lista = toJsonLdColeccion([alojamiento], 'https://api.example.com');
    expect(lista['@type']).toBe('ItemList');
    const [elemento] = lista.itemListElement as Record<string, unknown>[];
    expect(elemento.position).toBe(1);
    expect(elemento.item).not.toHaveProperty('@context');
  });
});

describe('toHal', () => {
  it('trae enlaces a las acciones siguientes y embebe los tipos de habitación', () => {
    const hal = toHal(alojamiento);
    expect(hal._links).toMatchObject({
      self: { href: '/api/v1/alojamientos/9b2f6a52-4f0e-4c7a-9d6e-2f1a3b4c5d6e' },
      collection: { href: '/api/v1/alojamientos' },
      disponibilidad: {
        href: '/api/v2/alojamientos/HTL-QUITO-001/availability{?checkin,checkout}',
        templated: true,
      },
      cotizar: { href: '/api/v2/alojamientos/availability' },
      reservar: { href: '/api/v1/reservas' },
    });
    expect(hal._embedded).toEqual({
      tiposHabitacion: alojamiento.tiposHabitacion,
    });
    expect(hal).not.toHaveProperty('tiposHabitacion');
  });

  it('no ofrece disponibilidad si el alojamiento no tiene código de integración', () => {
    const hal = toHal({ ...alojamiento, codigoIntegracion: null });
    expect(hal._links).not.toHaveProperty('disponibilidad');
  });

  it('la colección usa _embedded.alojamientos y el self recibido', () => {
    const hal = toHalColeccion([alojamiento], '/api/v1/alojamientos?ciudad=Quito');
    expect(hal).toMatchObject({
      total: 1,
      _links: { self: { href: '/api/v1/alojamientos?ciudad=Quito' } },
    });
  });
});

describe('baseUrlDesde', () => {
  const original = process.env.PUBLIC_BASE_URL;
  afterEach(() => {
    if (original === undefined) delete process.env.PUBLIC_BASE_URL;
    else process.env.PUBLIC_BASE_URL = original;
  });

  it('respeta el proxy de Azure (x-forwarded-proto)', () => {
    delete process.env.PUBLIC_BASE_URL;
    expect(
      baseUrlDesde({ 'x-forwarded-proto': 'https', host: 'mi-app.azurewebsites.net' }),
    ).toBe('https://mi-app.azurewebsites.net');
  });

  it('prefiere PUBLIC_BASE_URL si está configurada', () => {
    process.env.PUBLIC_BASE_URL = 'https://estadia.example.com/';
    expect(baseUrlDesde({ host: 'interno:3000' })).toBe('https://estadia.example.com');
  });
});
