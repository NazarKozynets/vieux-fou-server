import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AdminHttpAccess, readAdminSession } from './presentation/http/admin-http-access';

@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(@Inject(AdminHttpAccess) private readonly access: AdminHttpAccess) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const { auth } = this.access.checkRequest(request, http.getResponse<Response>());
    if (!(await auth.isAuthenticated(readAdminSession(request)))) {
      throw new UnauthorizedException('Admin session is required');
    }
    return true;
  }
}
