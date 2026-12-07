/**
 * Bulkhead (Semana 15.2): limita cuántas llamadas simultáneas puede consumir
 * una dependencia. Si una dependencia se vuelve lenta, solo agota SU
 * compartimento y no arrastra al resto del sistema.
 *
 * - Hasta `maxConcurrent` llamadas corren a la vez.
 * - Hasta `maxQueue` llamadas esperan turno.
 * - Si la cola también está llena, se rechaza de inmediato con
 *   BulkheadRejectedError (fallar rápido es mejor que acumular espera).
 */
export interface BulkheadOptions {
  name: string;
  maxConcurrent: number;
  maxQueue: number;
}

export class BulkheadRejectedError extends Error {
  constructor(readonly dependency: string) {
    super(
      `Bulkhead lleno para ${dependency}: demasiadas llamadas simultáneas, se rechaza para proteger al resto del sistema.`,
    );
    this.name = 'BulkheadRejectedError';
  }
}

export class Bulkhead {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly options: BulkheadOptions) {
    if (options.maxConcurrent < 1) {
      throw new Error('maxConcurrent debe ser al menos 1.');
    }
    if (options.maxQueue < 0) {
      throw new Error('maxQueue no puede ser negativo.');
    }
  }

  get activeCount(): number {
    return this.active;
  }

  get queuedCount(): number {
    return this.waiting.length;
  }

  async execute<T>(operation: () => Promise<T>): Promise<T> {
    if (this.active < this.options.maxConcurrent) {
      this.active += 1;
    } else {
      if (this.waiting.length >= this.options.maxQueue) {
        throw new BulkheadRejectedError(this.options.name);
      }
      // El cupo se entrega directamente al que espera (ver finally), así
      // nunca corren más de maxConcurrent llamadas a la vez.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }

    try {
      return await operation();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active -= 1;
    }
  }
}
