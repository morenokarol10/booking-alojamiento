/**
 * Circuit Breaker (Semana 15.2) sin dependencias externas.
 *
 * Máquina de tres estados:
 *  - CLOSED: las llamadas pasan; se cuentan los fallos consecutivos.
 *  - OPEN: tras `failureThreshold` fallos seguidos, las llamadas fallan al
 *    instante con CircuitOpenError, sin tocar el servicio caído.
 *  - HALF_OPEN: pasado `halfOpenAfterMs`, deja pasar UNA llamada de prueba.
 *    Si funciona vuelve a CLOSED; si falla vuelve a OPEN y reinicia el reloj.
 *
 * Se crea UNA instancia por dependencia de destino (nunca una global), para
 * que la caída de un servicio no corte el tráfico hacia otros sanos.
 */
export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  /** Nombre de la dependencia protegida; aparece en logs y errores. */
  name: string;
  /** Fallos consecutivos necesarios para abrir el circuito. */
  failureThreshold: number;
  /** Tiempo en OPEN antes de permitir una llamada de prueba. */
  halfOpenAfterMs: number;
  /** Se llama en cada cambio de estado (útil para logs/observabilidad). */
  onStateChange?: (from: CircuitState, to: CircuitState) => void;
  /** Reloj inyectable para pruebas. */
  now?: () => number;
}

export class CircuitOpenError extends Error {
  constructor(
    readonly dependency: string,
    readonly retryAfterMs: number,
  ) {
    super(
      `Circuito abierto hacia ${dependency}: se omite la llamada (nuevo intento en ${Math.ceil(retryAfterMs / 1000)} s).`,
    );
    this.name = 'CircuitOpenError';
  }
}

export class CircuitBreaker {
  private currentState: CircuitState = 'CLOSED';
  private consecutiveFailures = 0;
  private openedAt = 0;
  private trialInFlight = false;
  private readonly now: () => number;

  constructor(private readonly options: CircuitBreakerOptions) {
    if (options.failureThreshold < 1) {
      throw new Error('failureThreshold debe ser al menos 1.');
    }
    if (options.halfOpenAfterMs < 0) {
      throw new Error('halfOpenAfterMs no puede ser negativo.');
    }
    this.now = options.now ?? Date.now;
  }

  get name(): string {
    return this.options.name;
  }

  /** Estado actual; pasa a HALF_OPEN automáticamente cuando venció la espera. */
  get state(): CircuitState {
    if (
      this.currentState === 'OPEN' &&
      this.now() - this.openedAt >= this.options.halfOpenAfterMs
    ) {
      this.transition('HALF_OPEN');
    }
    return this.currentState;
  }

  /** true si una llamada ahora sería rechazada sin intentarla. */
  isOpen(): boolean {
    const state = this.state;
    return state === 'OPEN' || (state === 'HALF_OPEN' && this.trialInFlight);
  }

  /** Milisegundos que faltan para la próxima llamada de prueba. */
  retryAfterMs(): number {
    if (this.state !== 'OPEN') return 0;
    return Math.max(
      0,
      this.options.halfOpenAfterMs - (this.now() - this.openedAt),
    );
  }

  async execute<T>(operation: () => Promise<T>): Promise<T> {
    const state = this.state;
    if (state === 'OPEN') {
      throw new CircuitOpenError(this.options.name, this.retryAfterMs());
    }
    const isTrial = state === 'HALF_OPEN';
    if (isTrial) {
      if (this.trialInFlight) {
        throw new CircuitOpenError(this.options.name, 0);
      }
      this.trialInFlight = true;
    }

    try {
      const result = await operation();
      this.recordSuccess();
      return result;
    } catch (error) {
      this.recordFailure();
      throw error;
    } finally {
      if (isTrial) this.trialInFlight = false;
    }
  }

  private recordSuccess(): void {
    this.consecutiveFailures = 0;
    if (this.currentState !== 'CLOSED') this.transition('CLOSED');
  }

  private recordFailure(): void {
    this.consecutiveFailures += 1;
    if (
      this.currentState === 'HALF_OPEN' ||
      this.consecutiveFailures >= this.options.failureThreshold
    ) {
      this.openedAt = this.now();
      if (this.currentState !== 'OPEN') this.transition('OPEN');
    }
  }

  private transition(to: CircuitState): void {
    const from = this.currentState;
    if (from === to) return;
    this.currentState = to;
    this.options.onStateChange?.(from, to);
  }
}
