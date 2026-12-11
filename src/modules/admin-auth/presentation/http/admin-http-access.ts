import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { isIPv4 } from 'node:net';
import type { AdminAuth } from '../../application/admin-auth';

export const ADMIN_AUTH_CONTEXT = Symbol('AdminAuthContext');
export const ADMIN_SESSION_COOKIE = 'vf_admin_session';
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface AdminAuthContext {
  origin: string;
  secure: boolean;
  auth: AdminAuth;
}

export function isLoopback(address: string | undefined): boolean {
  const host = address?.replace(/^::ffff:/i, '') ?? '';
  return host === '::1' || (isIPv4(host) && host.startsWith('127.'));
}

export function sessionCookieOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, sameSite: 'strict', secure, path: '/api/admin' };
}

export function readAdminSession(request: Request): string | undefined {
  const cookies = request.headers.cookie?.split(';') ?? [];
  const prefix = `${ADMIN_SESSION_COOKIE}=`;
  const matches = cookies
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith(prefix));
  if (matches.length !== 1) {
    return undefined;
  }

  const token = matches[0].slice(prefix.length);
  return SESSION_TOKEN_PATTERN.test(token) ? token : undefined;
}

@Injectable()
export class AdminHttpAccess {
  constructor(@Inject(ADMIN_AUTH_CONTEXT) private readonly context: AdminAuthContext | null) {}

  get config(): AdminAuthContext {
    if (!this.context) {
      throw new ServiceUnavailableException('Admin authentication is disabled');
    }
    return this.context;
  }

  checkRequest(request: Request, response: Response): AdminAuthContext {
    response.setHeader('Cache-Control', 'no-store');
    const config = this.config;
    const loopback = isLoopback(request.socket.remoteAddress);
    if (!loopback && !(config.secure && request.secure)) {
      throw new ForbiddenException('Admin transport is not allowed');
    }
    if (!SAFE_METHODS.has(request.method) && request.headers.origin !== config.origin) {
      throw new ForbiddenException('Admin origin is not allowed');
    }

    // Express otherwise responds to conditional admin reads with 304.
    delete request.headers['if-none-match'];
    delete request.headers['if-modified-since'];
    return config;
  }
}

@Injectable()
export class AdminRequestGuard implements CanActivate {
  constructor(@Inject(AdminHttpAccess) private readonly access: AdminHttpAccess) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    this.access.checkRequest(http.getRequest<Request>(), http.getResponse<Response>());
    return true;
  }
}
