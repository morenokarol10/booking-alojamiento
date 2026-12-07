import { Bulkhead, BulkheadRejectedError } from './bulkhead';

describe('Bulkhead', () => {
  function deferred() {
    let resolve: () => void = () => undefined;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    return { promise, resolve };
  }

  it('nunca ejecuta más llamadas simultáneas que el límite', async () => {
    const bulkhead = new Bulkhead({
      name: 'booking-checkin',
      maxConcurrent: 2,
      maxQueue: 5,
    });
    let running = 0;
    let maxObserved = 0;
    const gates = Array.from({ length: 5 }, () => deferred());

    const calls = gates.map((gate) =>
      bulkhead.execute(async () => {
        running += 1;
        maxObserved = Math.max(maxObserved, running);
        await gate.promise;
        running -= 1;
      }),
    );

    await Promise.resolve();
    expect(bulkhead.activeCount).toBe(2);
    expect(bulkhead.queuedCount).toBe(3);

    gates.forEach((gate) => gate.resolve());
    await Promise.all(calls);
    expect(maxObserved).toBe(2);
    expect(bulkhead.activeCount).toBe(0);
  });

  it('rechaza de inmediato cuando el compartimento y su cola están llenos', async () => {
    const bulkhead = new Bulkhead({
      name: 'booking-stock',
      maxConcurrent: 1,
      maxQueue: 1,
    });
    const gate = deferred();
    const first = bulkhead.execute(() => gate.promise);
    const second = bulkhead.execute(() => Promise.resolve());

    await expect(
      bulkhead.execute(() => Promise.resolve()),
    ).rejects.toBeInstanceOf(BulkheadRejectedError);

    gate.resolve();
    await Promise.all([first, second]);
  });

  it('libera el cupo aunque la operación falle', async () => {
    const bulkhead = new Bulkhead({
      name: 'booking-stock',
      maxConcurrent: 1,
      maxQueue: 0,
    });
    await expect(
      bulkhead.execute(() => Promise.reject(new Error('fallo'))),
    ).rejects.toThrow('fallo');
    await expect(bulkhead.execute(() => Promise.resolve('ok'))).resolves.toBe(
      'ok',
    );
  });
});
