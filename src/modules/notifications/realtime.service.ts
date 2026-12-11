import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { TLSSocket } from 'node:tls';
import { WebSocket, WebSocketServer } from 'ws';
import type { RuntimeConfig } from '../../infrastructure/config/runtime-config';
import { RUNTIME_CONFIG } from '../../infrastructure/config/runtime-config.module';
import type { RealtimeEvent } from '../../infrastructure/database/record-change';
import {
  AdminHttpAccess,
  isLoopback,
  readAdminSession,
} from '../admin-auth/presentation/http/admin-http-access';
import {
  type ChangeSignal,
  PostgresChangeListener,
} from './infrastructure/postgres-change-listener';

const adminRoute = '/api/admin/realtime';
const publicRoute = '/api/realtime';
const maxPendingAdminUpgrades = 32;
const heartbeatMs = 15_000;
const sessionCheckMs = 5_000;
const sessionCheckTimeoutMs = 5_000;

async function withSessionDeadline(check: Promise<boolean>): Promise<boolean> {
  const timer = new AbortController();
  try {
    return await Promise.race([
      check,
      delay(sessionCheckTimeoutMs, undefined, { signal: timer.signal, ref: false }).then(() => {
        throw new Error('Admin session check timed out');
      }),
    ]);
  } finally {
    timer.abort();
  }
}

function rejectUpgrade(socket: Duplex, status: string): void {
  if (socket.writable) {
    socket.end(
      `HTTP/1.1 ${status}\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: 0\r\n\r\n`,
      () => socket.destroy(),
    );
  }
}

function sendEvent(client: WebSocket, type: RealtimeEvent): void {
  if (client.readyState !== WebSocket.OPEN) {
    return;
  }
  if (client.bufferedAmount > 64 * 1024) {
    client.terminate();
    return;
  }
  client.send(JSON.stringify({ type }));
}

@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly websocket = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  private readonly listener: PostgresChangeListener;
  private readonly admin = new Map<WebSocket, string>();
  private readonly public = new Set<WebSocket>();
  private readonly alive = new WeakSet<WebSocket>();
  private readonly pendingUpgrades = new Set<Duplex>();
  private readonly pendingEvents = new Set<RealtimeEvent>();
  private server?: Server;
  private heartbeat?: NodeJS.Timeout;
  private sessionCheck?: NodeJS.Timeout;
  private sessionRevision = 0;
  private checkRequested = false;
  private checking = false;

  constructor(
    @Inject(RUNTIME_CONFIG) config: RuntimeConfig,
    @Inject(AdminHttpAccess) private readonly access: AdminHttpAccess,
  ) {
    this.listener = new PostgresChangeListener(
      config.database.url,
      (type) => this.receive(type),
      () => {
        this.logger.warn('PostgreSQL realtime listener disconnected');
        // An interruption can drop invalidations. Reconnecting clients fetch a fresh HTTP snapshot.
        this.pendingEvents.clear();
        this.checkRequested = false;
        this.sessionRevision++;
        this.admin.clear();
        this.public.clear();
        for (const client of this.websocket.clients) {
          client.close(1012, 'Reconnect for a fresh snapshot');
        }
      },
    );
  }

  attach(server: Server): void {
    if (this.server === server) {
      return;
    }
    if (this.server) {
      throw new Error('Realtime is already attached to another HTTP server');
    }
    this.server = server;
    server.on('upgrade', this.upgrade);
    this.listener.start();
    this.heartbeat = setInterval(() => this.ping(), heartbeatMs);
    this.heartbeat.unref();
    // Natural expiry generates no database write. Also recheck before every admin signal.
    this.sessionCheck = setInterval(() => this.requestSessionCheck(), sessionCheckMs);
    this.sessionCheck.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.server?.off('upgrade', this.upgrade);
    clearInterval(this.heartbeat);
    clearInterval(this.sessionCheck);
    for (const socket of this.pendingUpgrades) {
      socket.destroy();
    }
    for (const client of this.websocket.clients) {
      client.terminate();
    }
    this.websocket.close();
    await this.listener.stop();
  }

  private readonly upgrade = (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
    socket.once('error', () => socket.destroy());
    void this.accept(request, socket, head).catch(() =>
      rejectUpgrade(socket, '503 Service Unavailable'),
    );
  };

  private async accept(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const path = request.url?.split('?', 1)[0];
    if (path !== adminRoute && path !== publicRoute) {
      return rejectUpgrade(socket, '404 Not Found');
    }
    if (!this.listener.ready) {
      return rejectUpgrade(socket, '503 Service Unavailable');
    }
    if (path === publicRoute) {
      this.open(request, socket, head);
      return;
    }

    const { auth, origin, secure } = this.access.config;
    const directTls = request.socket instanceof TLSSocket && request.socket.encrypted;
    if (
      request.headers.origin !== origin ||
      (!isLoopback(request.socket.remoteAddress) && !(secure && directTls))
    ) {
      return rejectUpgrade(socket, '403 Forbidden');
    }
    // The existing HTTP cookie parser uses only IncomingMessage headers.
    const token = readAdminSession(request as Parameters<typeof readAdminSession>[0]);
    if (!token) {
      return rejectUpgrade(socket, '401 Unauthorized');
    }
    if (this.pendingUpgrades.size >= maxPendingAdminUpgrades) {
      return rejectUpgrade(socket, '503 Service Unavailable');
    }

    this.pendingUpgrades.add(socket);
    socket.pause();
    try {
      if (!(await withSessionDeadline(auth.isAuthenticated(token)))) {
        return rejectUpgrade(socket, '401 Unauthorized');
      }
      if (!this.listener.ready) {
        return rejectUpgrade(socket, '503 Service Unavailable');
      }
      if (!socket.destroyed) {
        this.open(request, socket, head, token);
      }
    } finally {
      this.pendingUpgrades.delete(socket);
    }
  }

  private open(request: IncomingMessage, socket: Duplex, head: Buffer, token?: string): void {
    this.websocket.handleUpgrade(request, socket, head, (client) => {
      this.alive.add(client);
      client.on('pong', () => this.alive.add(client));
      client.on('error', () => client.terminate());
      client.on('message', () => client.close(1008, 'Server events only'));
      client.once('close', () => {
        this.admin.delete(client);
        this.public.delete(client);
      });
      if (token === undefined) {
        this.public.add(client);
      } else {
        this.admin.set(client, token);
        // Covers a logout notification that arrived while the upgrade query was in flight.
        this.requestSessionCheck();
      }
      socket.resume();
    });
  }

  private ping(): void {
    for (const client of this.websocket.clients) {
      if (!this.alive.delete(client) || client.readyState !== WebSocket.OPEN) {
        client.terminate();
      } else {
        client.ping();
      }
    }
  }

  private receive(type: ChangeSignal): void {
    if (type === 'admin.sessions.changed') {
      this.sessionRevision++;
      this.requestSessionCheck();
      return;
    }
    if (type === 'catalog.changed') {
      for (const client of this.public) {
        sendEvent(client, type);
      }
    }
    this.requestSessionCheck(type);
  }

  private requestSessionCheck(type?: RealtimeEvent): void {
    if (this.admin.size === 0 || !this.listener.ready) {
      return;
    }
    if (type) {
      this.pendingEvents.add(type);
    }
    this.checkRequested = true;
    if (!this.checking) {
      void this.checkSessions();
    }
  }

  private async checkSessions(): Promise<void> {
    this.checking = true;
    while (this.checkRequested) {
      this.checkRequested = false;
      const revision = this.sessionRevision;
      const events = [...this.pendingEvents];
      this.pendingEvents.clear();
      const clients = [...this.admin];
      const { auth } = this.access.config;
      const tokens = new Set(clients.map(([, token]) => token));
      const sessions = new Map(
        await Promise.all(
          [...tokens].map(
            async (token) =>
              [
                token,
                await withSessionDeadline(auth.isAuthenticated(token)).catch(() => false),
              ] as const,
          ),
        ),
      );
      if (!this.listener.ready) {
        continue;
      }
      if (revision !== this.sessionRevision) {
        for (const event of events) {
          this.pendingEvents.add(event);
        }
        continue;
      }
      for (const [client, token] of clients) {
        if (sessions.get(token)) {
          for (const event of events) {
            sendEvent(client, event);
          }
        } else {
          this.admin.delete(client);
          client.close(1008, 'Admin session expired or revoked');
        }
      }
    }
    this.checking = false;
  }
}

export function attachRealtime(server: Server, service: RealtimeService): void {
  service.attach(server);
}
