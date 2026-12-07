import type { Request, Response } from 'express';
import { AccommodationsController } from './accommodations.controller';
import type { AccommodationsService } from './accommodations.service';

describe('AccommodationsController · negociación de contenido', () => {
  const alojamiento = {
    id: '9b2f6a52-4f0e-4c7a-9d6e-2f1a3b4c5d6e',
    codigoIntegracion: 'HTL-QUITO-001',
    nombre: 'Suite Familiar Quito',
    descripcion: null,
    tipo: 'hotel',
    ciudad: 'Quito',
    direccion: 'Centro, Quito',
    coordenadas: { latitud: -0.22, longitud: -78.51 },
    precioBaseNoche: 85.5,
    moneda: 'USD',
    capacidadMaxima: 4,
    tiposHabitacion: [],
    servicios: [],
    imagenes: [],
  };
  const detalle = { data: alojamiento, message: 'Alojamiento consultado correctamente.' };
  const lista = { data: [alojamiento], message: 'Alojamientos consultados correctamente.' };

  function crear() {
    const service = {
      findOne: jest.fn().mockResolvedValue(detalle),
      findAll: jest.fn().mockResolvedValue(lista),
    };
    const controller = new AccommodationsController(
      service as unknown as AccommodationsService,
    );
    const response = { vary: jest.fn(), type: jest.fn() };
    const request = (accept?: string) =>
      ({
        headers: { accept, host: 'api.example.com', 'x-forwarded-proto': 'https' },
        originalUrl: '/api/v1/alojamientos?ciudad=Quito',
      }) as unknown as Request;
    return { controller, response, request };
  }

  it('sin Accept especial devuelve exactamente la misma respuesta JSON de siempre', async () => {
    const { controller, response, request } = crear();
    await expect(
      controller.findOne(alojamiento.id, request('application/json, text/plain, */*'), response as unknown as Response),
    ).resolves.toBe(detalle);
    await expect(
      controller.findAll({}, request(undefined), response as unknown as Response),
    ).resolves.toBe(lista);
    expect(response.type).not.toHaveBeenCalled();
    expect(response.vary).toHaveBeenCalledWith('Accept');
  });

  it('con Accept: application/ld+json responde schema.org', async () => {
    const { controller, response, request } = crear();
    const resultado = await controller.findOne(
      alojamiento.id,
      request('application/ld+json'),
      response as unknown as Response,
    );
    expect(response.type).toHaveBeenCalledWith('application/ld+json');
    expect(resultado).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Hotel',
      '@id': 'https://api.example.com/api/v1/alojamientos/9b2f6a52-4f0e-4c7a-9d6e-2f1a3b4c5d6e',
    });
  });

  it('con Accept: application/hal+json responde con _links', async () => {
    const { controller, response, request } = crear();
    const resultado = await controller.findAll(
      { ciudad: 'Quito' },
      request('application/hal+json'),
      response as unknown as Response,
    );
    expect(response.type).toHaveBeenCalledWith('application/hal+json');
    expect(resultado).toMatchObject({
      total: 1,
      _links: { self: { href: '/api/v1/alojamientos?ciudad=Quito' } },
    });
  });
});
