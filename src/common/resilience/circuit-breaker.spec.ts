import { CircuitBreaker, CircuitOpenError } from './circuit-breaker';

describe('CircuitBreaker', () => {
  function createBreaker(onStateChange = jest.fn()) {
    let clock = 0;
    const breaker = new CircuitBreaker({
      name: 'booking-core',
      failureThreshold: 3,
      halfOpenAfterMs: 30_000,
      onStateChange,
      now: () => clock,
    });
    return {
      breaker,
      onStateChange,
      advance: (ms: number) => {
        clock += ms;
      },
    };
  }

  const fail = () => Promise.reject(new Error('Booking caído'));
  const succeed = () => Promise.resolve('ok');

  it('deja pasar llamadas y se mantiene cerrado mientras no haya fallos seguidos', async () => {
    const { breaker } = createBreaker();
    await expect(breaker.execute(fail)).rejects.toThrow('Booking caído');
    await expect(breaker.execute(succeed)).resolves.toBe('ok');
    await expect(breaker.execute(fail)).rejects.toThrow('Booking caído');
    expect(breaker.state).toBe('CLOSED');
  });

  it('se abre tras el umbral de fallos consecutivos y falla rápido sin llamar', async () => {
    const { breaker, onStateChange } = createBreaker();
    for (let i = 0; i < 3; i += 1) {
      await expect(breaker.execute(fail)).rejects.toThrow('Booking caído');
    }
    expect(breaker.state).toBe('OPEN');
    expect(onStateChange).toHaveBeenCalledWith('CLOSED', 'OPEN');

    const operation = jest.fn(succeed);
    await expect(breaker.execute(operation)).rejects.toBeInstanceOf(
      CircuitOpenError,
    );
    expect(operation).not.toHaveBeenCalled();
    expect(breaker.isOpen()).toBe(true);
  });

  it('pasa a semiabierto tras la espera y se cierra si la prueba funciona', async () => {
    const { breaker, advance, onStateChange } = createBreaker();
    for (let i = 0; i < 3; i += 1) {
      await breaker.execute(fail).catch(() => undefined);
    }
    advance(30_000);
    expect(breaker.state).toBe('HALF_OPEN');

    await expect(breaker.execute(succeed)).resolves.toBe('ok');
    expect(breaker.state).toBe('CLOSED');
    expect(onStateChange).toHaveBeenLastCalledWith('HALF_OPEN', 'CLOSED');
  });

  it('vuelve a abrirse si la llamada de prueba falla', async () => {
    const { breaker, advance } = createBreaker();
    for (let i = 0; i < 3; i += 1) {
      await breaker.execute(fail).catch(() => undefined);
    }
    advance(30_000);
    await expect(breaker.execute(fail)).rejects.toThrow('Booking caído');
    expect(breaker.state).toBe('OPEN');
    expect(breaker.retryAfterMs()).toBe(30_000);
  });

  it('en semiabierto permite una sola llamada de prueba a la vez', async () => {
    const { breaker, advance } = createBreaker();
    for (let i = 0; i < 3; i += 1) {
      await breaker.execute(fail).catch(() => undefined);
    }
    advance(30_000);

    let finishTrial: (value: string) => void = () => undefined;
    const trial = breaker.execute(
      () =>
        new Promise<string>((resolve) => {
          finishTrial = resolve;
        }),
    );
    await expect(breaker.execute(succeed)).rejects.toBeInstanceOf(
      CircuitOpenError,
    );
    finishTrial('ok');
    await expect(trial).resolves.toBe('ok');
    expect(breaker.state).toBe('CLOSED');
  });
});
