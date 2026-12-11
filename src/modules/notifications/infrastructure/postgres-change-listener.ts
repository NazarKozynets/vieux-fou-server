import { Client, type Notification } from 'pg';
import { CHANGE_CHANNEL, type RealtimeEvent } from '../../../infrastructure/database/record-change';

export type ChangeSignal = RealtimeEvent | 'admin.sessions.changed';

export class PostgresChangeListener {
  private client?: Client;
  private retry?: NodeJS.Timeout;
  private heartbeat?: NodeJS.Timeout;
  private retryDelay = 250;
  private listening = false;

  constructor(
    private readonly url: string,
    private readonly receive: (type: ChangeSignal) => void,
    private readonly lost: () => void,
  ) {}

  get ready(): boolean {
    return this.listening;
  }

  start(): void {
    void this.connect();
  }

  async stop(): Promise<void> {
    clearTimeout(this.retry);
    clearInterval(this.heartbeat);
    const client = this.client;
    this.client = undefined;
    this.listening = false;
    await client?.end();
  }

  private async connect(): Promise<void> {
    // LISTEN must stay on one physical connection, outside the request pool's budget.
    const client = new Client({
      connectionString: this.url,
      application_name: 'vieux-fou-realtime',
      connectionTimeoutMillis: 5_000,
      query_timeout: 5_000,
      keepAlive: true,
    });
    this.client = client;
    const disconnect = () => this.disconnect(client);
    client.on('error', disconnect);
    client.on('end', disconnect);
    try {
      await client.connect();
      const scope = await client.query<{ schema: string }>('SELECT current_schema() AS schema');
      const schema = scope.rows[0].schema;
      client.on('notification', (notification) => {
        if (this.client === client && this.listening) {
          const type = readSignal(notification, schema);
          if (type) {
            this.receive(type);
          }
        }
      });
      await client.query(`LISTEN ${CHANGE_CHANNEL}`);
      if (this.client !== client) {
        return;
      }
      this.listening = true;
      this.retryDelay = 250;
      this.heartbeat = setInterval(() => void client.query('SELECT 1').catch(disconnect), 10_000);
      this.heartbeat.unref();
    } catch {
      disconnect();
    }
  }

  private disconnect(client: Client): void {
    if (this.client !== client) {
      return;
    }
    this.client = undefined;
    const wasListening = this.listening;
    this.listening = false;
    clearInterval(this.heartbeat);
    void client.end().catch(() => {});

    if (wasListening) {
      this.lost();
    }
    this.retry = setTimeout(() => void this.connect(), this.retryDelay);
    this.retry.unref();
    this.retryDelay = Math.min(this.retryDelay * 2, 5_000);
  }
}

function readSignal(event: Notification, schema: string): ChangeSignal | undefined {
  if (event.channel !== CHANGE_CHANNEL || !event.payload) {
    return;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(event.payload);
  } catch {
    return;
  }
  if (!payload || typeof payload !== 'object' || !('schema' in payload) || !('type' in payload)) {
    return;
  }
  if (payload.schema !== schema) {
    return;
  }
  switch (payload.type) {
    case 'catalog.changed':
    case 'orders.changed':
    case 'notifications.changed':
    case 'admin.sessions.changed':
      return payload.type;
  }
}
