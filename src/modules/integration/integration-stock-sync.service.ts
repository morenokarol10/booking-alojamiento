import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqp from 'amqplib';
import type { ChannelModel, ConfirmChannel, Message } from 'amqplib';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CLIENT } from '../../supabase/supabase.module';
import {
  CircuitBreaker,
  CircuitOpenError,
} from '../../common/resilience/circuit-breaker';

type StockData = {
  alojamientoId?: string;
  tipoHabitacionCodigo?: string;
  fecha?: string;
  unidadesDisponibles?: number;
  reason?: string;
};

type OutboxStockEvent = {
  id: string;
  /** ID de la petición que originó el cambio (si se registró). */
  correlation_id?: string | null;
  data: StockData;
};

type StockSyncMode = 'rabbitmq' | 'rest' | 'disabled';

/** Cada cuánto se revisa la dead-letter de la Outbox para alertar. */
const DEAD_LETTER_CHECK_MS = 60_000;

@Injectable()
export class IntegrationStockSyncService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(IntegrationStockSyncService.name);
  private readonly serviceId: string;
  private readonly exchange: string;
  private readonly routingKey: string;
  private readonly mode: StockSyncMode;
  private readonly rabbitUrl?: string;
  private readonly bookingStockUrl?: URL;
  private readonly bookingApiKey?: string;
  private readonly returnedMessages = new Set<string>();
  private connection?: ChannelModel;
  private channel?: ConfirmChannel;
  private interval?: NodeJS.Timeout;
  private deadLetterInterval?: NodeJS.Timeout;
  private deadLetterCheckAvailable = true;
  /**
   * Circuit Breaker hacia el endpoint de stock de Booking Core (Semana 15).
   * 5 fallos transitorios seguidos (red, timeout, HTTP 5xx o 429) lo abren;
   * mientras está abierto no se reclaman eventos de la Outbox, así no se
   * gastan reintentos ni se golpea a un servicio caído. A los 30 s deja
   * pasar un solo evento de prueba.
   */
  private readonly bookingStockBreaker = new CircuitBreaker({
    name: 'Booking Core (stock)',
    failureThreshold: 5,
    halfOpenAfterMs: 30_000,
    onStateChange: (from, to) =>
      this.logger.warn(
        `Circuit Breaker de stock hacia Booking Core: ${from} -> ${to}.`,
      ),
  });
  private dispatching = false;
  private lastConnectionWarningAt = 0;
  private nextConnectionAttemptAt = 0;
  private connectionAttempts = 0;

  constructor(
    @Inject(SUPABASE_CLIENT) private readonly supabase: SupabaseClient,
    private readonly config: ConfigService,
  ) {
    this.serviceId =
      this.config.get<string>('INVENTORY_SERVICE_ID') ??
      this.config.get<string>('NODE_ID') ??
      'NODE_ALO';
    this.exchange =
      this.config.get<string>('RABBITMQ_EXCHANGE') ?? 'booking.events';
    this.routingKey =
      this.config.get<string>('RABBITMQ_ROUTING_KEY') ?? 'stock.updated';
    const rabbitUrl = this.config.get<string>('RABBITMQ_URL')?.trim();
    this.rabbitUrl = rabbitUrl || undefined;
    const mode =
      this.config.get<string>('STOCK_SYNC_MODE') ??
      this.config.get<string>('EVENT_BUS_MODE') ??
      'rabbitmq';
    if (mode !== 'rabbitmq' && mode !== 'rest' && mode !== 'disabled') {
      throw new Error(
        'STOCK_SYNC_MODE must be "rest", "rabbitmq", or "disabled".',
      );
    }
    this.mode = mode;
    if (mode === 'rabbitmq' && this.rabbitUrl) {
      this.validateRabbitUrl(this.rabbitUrl);
    }
    if (mode === 'rest') {
      this.bookingStockUrl = this.validateBookingStockUrl(
        this.config.get<string>('BOOKING_REST_STOCK_URL') ??
          'https://booking-core-api.azurewebsites.net/api/v3/inventory/stock',
      );
      this.bookingApiKey = this.config.get<string>('API_KEY')?.trim();
      if (!this.bookingApiKey) {
        throw new Error('API_KEY is required when STOCK_SYNC_MODE is "rest".');
      }
    }
  }

  onModuleInit(): void {
    if (this.mode === 'disabled') {
      this.logger.warn(
        'STOCK_SYNC_MODE=disabled; stock updates will remain in the Outbox.',
      );
      return;
    }

    if (this.mode === 'rabbitmq' && !this.rabbitUrl) {
      this.logger.warn(
        'RABBITMQ_URL is not configured; stock updates will remain in the Outbox.',
      );
      return;
    }

    this.startDispatcher();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.interval) clearInterval(this.interval);
    if (this.deadLetterInterval) clearInterval(this.deadLetterInterval);
    const channel = this.channel;
    const connection = this.connection;
    this.channel = undefined;
    this.connection = undefined;
    await channel?.close().catch(() => undefined);
    await connection?.close().catch(() => undefined);
  }

  private startDispatcher(): void {
    void this.dispatch().catch((error: unknown) =>
      this.logDispatchError(error),
    );
    this.interval = setInterval(() => {
      void this.dispatch().catch((error: unknown) =>
        this.logDispatchError(error),
      );
    }, 1000);
    this.interval.unref();

    this.deadLetterInterval = setInterval(() => {
      void this.checkDeadLetters();
    }, DEAD_LETTER_CHECK_MS);
    this.deadLetterInterval.unref();
  }

  /**
   * Alerta de la dead-letter (Semana 15.3): una DLQ sin monitoreo es tan
   * silenciosa como no tenerla. Si hay eventos que agotaron sus reintentos,
   * se registra un error visible en los logs de Azure/Render.
   * Si la migración 202612190001 aún no se aplicó, se omite sin fallar.
   */
  private async checkDeadLetters(): Promise<void> {
    if (!this.deadLetterCheckAvailable) return;
    try {
      const { data, error } = await this.supabase.rpc(
        'count_alojamiento_stock_dead_letter',
      );
      if (error) {
        this.deadLetterCheckAvailable = false;
        this.logger.warn(
          `No se pudo revisar la dead-letter de stock (${error.code ?? 'sin código'}); ¿falta aplicar la migración 202612190001?`,
        );
        return;
      }
      const total = typeof data === 'number' ? data : Number(data ?? 0);
      if (total > 0) {
        this.logger.error(
          `ALERTA DLQ: ${total} evento(s) de stock agotaron sus reintentos y están en dead-letter. Revisa la vista v_outbox_dead_letter en Supabase.`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `No se pudo revisar la dead-letter de stock: ${this.errorMessage(error)}`,
      );
    }
  }

  private async dispatch(): Promise<void> {
    if (this.dispatching) return;
    if (this.mode === 'disabled') return;
    this.dispatching = true;
    try {
      const channel =
        this.mode === 'rabbitmq' ? await this.getChannel() : undefined;
      if (this.mode === 'rabbitmq' && !channel) return;
      // Circuito abierto: Booking Core está fallando de forma sostenida.
      // No se reclaman eventos, así quedan intactos en la Outbox.
      if (this.mode === 'rest' && this.bookingStockBreaker.isOpen()) return;
      // En semiabierto solo se prueba con UN evento.
      const limit =
        this.mode === 'rest' && this.bookingStockBreaker.state === 'HALF_OPEN'
          ? 1
          : 10;

      const { data, error } = await this.supabase.rpc(
        'claim_alojamiento_stock_outbox',
        { p_limit: limit },
      );
      if (error) {
        throw new ServiceUnavailableException(
          `No se pudieron reclamar eventos de stock (${error.code ?? 'error de base de datos'}).`,
        );
      }

      for (const row of (data ?? []) as OutboxStockEvent[]) {
        try {
          if (this.mode === 'rest') {
            await this.publishRest(row);
          } else if (channel) {
            await this.publish(channel, row);
          } else {
            throw new Error('No hay un canal de stock disponible.');
          }
          await this.markDelivered(row.id, true);
        } catch (error) {
          await this.markDelivered(row.id, false, this.errorMessage(error));
          if (!(error instanceof CircuitOpenError)) {
            this.logger.error(
              `No se pudo sincronizar el evento de stock ${row.id}: ${this.errorMessage(error)}`,
            );
          }
        }
      }
    } finally {
      this.dispatching = false;
    }
  }

  private async getChannel(): Promise<ConfirmChannel | undefined> {
    if (this.channel) return this.channel;

    const now = Date.now();
    if (now < this.nextConnectionAttemptAt) return undefined;
    if (!this.rabbitUrl) return undefined;

    let connection: ChannelModel | undefined;
    let channel: ConfirmChannel | undefined;
    try {
      const connectionUrl = new URL(this.rabbitUrl);
      connectionUrl.searchParams.set('heartbeat', '30');
      const connected = await amqp.connect(connectionUrl.toString());
      const confirmChannel = await connected.createConfirmChannel();
      connection = connected;
      channel = confirmChannel;
      await confirmChannel.assertExchange(this.exchange, 'topic', {
        durable: true,
      });

      connected.on('error', (error: Error) => {
        this.invalidateConnection(connected, confirmChannel);
        this.warnConnection(error);
      });
      connected.on('close', () =>
        this.invalidateConnection(connected, confirmChannel),
      );
      confirmChannel.on('return', (message: Message) => {
        const id = message.properties.messageId;
        if (id) this.returnedMessages.add(id);
      });
      confirmChannel.on('error', (error: Error) => {
        this.invalidateConnection(connected, confirmChannel);
        this.warnConnection(error);
      });
      confirmChannel.on('close', () =>
        this.invalidateConnection(connected, confirmChannel),
      );

      this.connection = connected;
      this.channel = confirmChannel;
      this.connectionAttempts = 0;
      this.nextConnectionAttemptAt = 0;
      return confirmChannel;
    } catch (error) {
      await channel?.close().catch(() => undefined);
      await connection?.close().catch(() => undefined);
      this.connectionAttempts += 1;
      const delaySeconds = Math.min(2 ** (this.connectionAttempts - 1), 60);
      this.nextConnectionAttemptAt = Date.now() + delaySeconds * 1000;
      this.warnConnection(error);
      return undefined;
    }
  }

  private validateBookingStockUrl(value: string): URL {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error('BOOKING_REST_STOCK_URL must be a valid HTTPS URL.');
    }
    if (
      url.protocol !== 'https:' ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.pathname !== '/api/v3/inventory/stock' ||
      url.search ||
      url.hash
    ) {
      throw new Error(
        'BOOKING_REST_STOCK_URL must use HTTPS and the /api/v3/inventory/stock path.',
      );
    }
    return url;
  }

  private async publishRest(event: OutboxStockEvent): Promise<void> {
    const url = this.bookingStockUrl;
    const apiKey = this.bookingApiKey;
    if (!url || !apiKey) {
      throw new Error(
        'La configuración del canal REST de stock no está disponible.',
      );
    }

    const data = event.data;
    if (
      !data.alojamientoId ||
      !data.tipoHabitacionCodigo ||
      !data.fecha ||
      typeof data.unidadesDisponibles !== 'number' ||
      !Number.isInteger(data.unidadesDisponibles) ||
      data.unidadesDisponibles < 0 ||
      !data.reason
    ) {
      throw new Error('El evento de stock contiene datos incompletos.');
    }

    const body = JSON.stringify({
      item_id: `${data.alojamientoId}:${data.tipoHabitacionCodigo}`,
      available_units: data.unidadesDisponibles,
      date: data.fecha,
      reason: data.reason,
    });
    // Solo los fallos transitorios (red, timeout, 5xx, 429) cuentan para el
    // Circuit Breaker; un 4xx significa que Booking responde y rechazó el
    // dato, así que no indica que el servicio esté caído.
    const response = await this.bookingStockBreaker.execute(async () => {
      const result = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey,
          ...(event.correlation_id
            ? { 'X-Correlation-ID': event.correlation_id }
            : {}),
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (result.status >= 500 || result.status === 429) {
        throw new Error(
          `Booking stock endpoint returned HTTP ${result.status}.`,
        );
      }
      return result;
    });
    if (!response.ok) {
      throw new Error(
        `Booking stock endpoint returned HTTP ${response.status}.`,
      );
    }
  }

  private validateRabbitUrl(value: string): void {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(value);
    } catch {
      throw new Error('RABBITMQ_URL must be a valid AMQP URL.');
    }

    if (
      !['amqp:', 'amqps:'].includes(parsedUrl.protocol) ||
      !parsedUrl.hostname
    ) {
      throw new Error('RABBITMQ_URL must use the amqp:// or amqps:// scheme.');
    }
    if (
      this.config.get<string>('NODE_ENV') === 'production' &&
      parsedUrl.protocol !== 'amqps:'
    ) {
      throw new Error('Production RABBITMQ_URL must use amqps://.');
    }
  }

  private async publish(
    channel: ConfirmChannel,
    event: OutboxStockEvent,
  ): Promise<void> {
    const data = event.data;
    if (
      !data.alojamientoId ||
      !data.tipoHabitacionCodigo ||
      !data.fecha ||
      typeof data.unidadesDisponibles !== 'number' ||
      !Number.isInteger(data.unidadesDisponibles) ||
      data.unidadesDisponibles < 0 ||
      !data.reason
    ) {
      throw new Error('El evento de stock contiene datos incompletos.');
    }

    const payload = {
      service_id: this.serviceId,
      item_id: `${data.alojamientoId}:${data.tipoHabitacionCodigo}`,
      available_units: data.unidadesDisponibles,
      date: data.fecha,
      reason: data.reason,
    };
    const message = Buffer.from(JSON.stringify(payload));

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.returnedMessages.delete(event.id);
        reject(new Error('RabbitMQ publisher confirmation timed out.'));
      }, 10_000);
      channel.publish(
        this.exchange,
        this.routingKey,
        message,
        {
          contentType: 'application/json',
          deliveryMode: 2,
          mandatory: true,
          messageId: event.id,
          ...(event.correlation_id
            ? { correlationId: event.correlation_id }
            : {}),
          type: this.routingKey,
        },
        (error) => {
          clearTimeout(timer);
          if (this.returnedMessages.delete(event.id)) {
            reject(
              new Error(
                `RabbitMQ exchange "${this.exchange}" has no queue bound to "${this.routingKey}".`,
              ),
            );
          } else if (error) {
            reject(error);
          } else {
            resolve();
          }
        },
      );
    });
  }

  private invalidateConnection(
    connection: ChannelModel,
    channel: ConfirmChannel,
  ): void {
    if (this.connection !== connection) return;
    this.connection = undefined;
    this.channel = undefined;
    this.nextConnectionAttemptAt = 0;
    void channel.close().catch(() => undefined);
    void connection.close().catch(() => undefined);
  }

  private warnConnection(error: unknown): void {
    const now = Date.now();
    if (now - this.lastConnectionWarningAt < 30_000) return;
    this.lastConnectionWarningAt = now;
    this.logger.warn(
      `RabbitMQ is unavailable; stock events remain in the Outbox: ${this.errorMessage(error)}`,
    );
  }

  private async markDelivered(
    id: string,
    success: boolean,
    errorMessage?: string,
  ): Promise<void> {
    const { data, error } = await this.supabase.rpc(
      'finish_alojamiento_stock_outbox',
      {
        p_outbox_id: id,
        p_success: success,
        p_error: errorMessage ?? null,
      },
    );
    if (error || data !== true) {
      throw new ServiceUnavailableException(
        `No se pudo confirmar el evento de stock ${id} (${error?.code ?? 'evento inexistente'}).`,
      );
    }
  }

  private logDispatchError(error: unknown): void {
    this.logger.error(
      `No se pudo procesar la Outbox de stock: ${this.errorMessage(error)}`,
    );
  }

  private errorMessage(error: unknown): string {
    if (error instanceof Error) return error.message.slice(0, 500);
    return 'Error desconocido al publicar el evento.';
  }
}
