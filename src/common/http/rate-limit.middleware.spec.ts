import type { NextFunction, Request, Response } from 'express';
import { crearRateLimit, ipCliente } from './rate-limit.middleware';

describe('rate-limit middleware', () => {
  function peticion(ip: string, method = 'GET') {
    return {
      method,
      headers: { 'x-forwarded-for': ip },
      socket: { remoteAddress: '10.0.0.1' },
    } as unknown as Request;
  }

  function respuesta() {
    const response = {
      headers: {} as Record<string, string>,
      statusCode: 200,
      cuerpo: undefined as unknown,
      setHeader(nombre: string, valor: string) {
        this.headers[nombre] = valor;
      },
      status(codigo: number) {
        this.statusCode = codigo;
        return this;
      },
      json(cuerpo: unknown) {
        this.cuerpo = cuerpo;
        return this;
      },
    };
    return response;
  }

  function crear(limite = 3) {
    let reloj = 0;
    const middleware = crearRateLimit({
      nombre: 'prueba',
      limite,
      ventanaMs: 60_000,
      ahora: () => reloj,
    });
    const llamar = (ip: string, method = 'GET') => {
      const response = respuesta();
      const next = jest.fn();
      middleware(
        peticion(ip, method),
        response as unknown as Response,
        next as unknown as NextFunction,
      );
      return { response, next };
    };
    return { llamar, avanzar: (ms: number) => (reloj += ms) };
  }

  it('deja pasar hasta el límite e informa cuántas peticiones quedan', () => {
    const { llamar } = crear(3);
    const primera = llamar('1.1.1.1');
    expect(primera.next).toHaveBeenCalled();
    expect(primera.response.headers['RateLimit-Limit']).toBe('3');
    expect(primera.response.headers['RateLimit-Remaining']).toBe('2');
    llamar('1.1.1.1');
    expect(llamar('1.1.1.1').next).toHaveBeenCalled();
  });

  it('responde 429 con Retry-After al superar el límite', () => {
    const { llamar } = crear(3);
    for (let i = 0; i < 3; i += 1) llamar('1.1.1.1');
    const bloqueada = llamar('1.1.1.1');

    expect(bloqueada.next).not.toHaveBeenCalled();
    expect(bloqueada.response.statusCode).toBe(429);
    expect(bloqueada.response.headers['Retry-After']).toBe('60');
    expect(bloqueada.response.cuerpo).toMatchObject({ statusCode: 429 });
  });

  it('cuenta por IP: otro cliente no se ve afectado', () => {
    const { llamar } = crear(1);
    llamar('1.1.1.1');
    expect(llamar('1.1.1.1').response.statusCode).toBe(429);
    expect(llamar('2.2.2.2').next).toHaveBeenCalled();
  });

  it('reinicia el contador cuando termina la ventana', () => {
    const { llamar, avanzar } = crear(1);
    llamar('1.1.1.1');
    expect(llamar('1.1.1.1').response.statusCode).toBe(429);
    avanzar(60_000);
    expect(llamar('1.1.1.1').next).toHaveBeenCalled();
  });

  it('no cuenta las peticiones OPTIONS (preflight CORS)', () => {
    const { llamar } = crear(1);
    llamar('1.1.1.1', 'OPTIONS');
    llamar('1.1.1.1', 'OPTIONS');
    expect(llamar('1.1.1.1').next).toHaveBeenCalled();
  });
});

describe('ipCliente', () => {
  const con = (xff: string | undefined, remota = '10.0.0.1') =>
    ({
      headers: xff === undefined ? {} : { 'x-forwarded-for': xff },
      socket: { remoteAddress: remota },
    }) as unknown as Request;

  it('usa la última IP de X-Forwarded-For (la que agregó el proxy de Azure) sin el puerto', () => {
    expect(ipCliente(con('9.9.9.9, 181.39.10.20:52344'))).toBe('181.39.10.20');
  });

  it('acepta IPv6 con corchetes y puerto', () => {
    expect(ipCliente(con('[2800:bf0::1]:443'))).toBe('2800:bf0::1');
  });

  it('sin X-Forwarded-For usa la dirección del socket', () => {
    expect(ipCliente(con(undefined, '127.0.0.1'))).toBe('127.0.0.1');
  });
});
