import { Module } from '@nestjs/common';
import type { DatabaseConnection } from '../../infrastructure/database/database';
import { DATABASE, DatabaseModule } from '../../infrastructure/database/database.module';
import { Sql } from '../../infrastructure/database/sql';
import { AdminAuthGuard } from './admin-auth.guard';
import { AdminAuth } from './application/admin-auth';
import { readAdminCredentials } from './infrastructure/admin-credentials';
import { PostgresAdminAuthStore } from './infrastructure/postgres-admin-auth.store';
import { AdminAuthController } from './presentation/http/admin-auth.controller';
import {
  ADMIN_AUTH_CONTEXT,
  type AdminAuthContext,
  AdminHttpAccess,
  AdminRequestGuard,
  isLoopback,
} from './presentation/http/admin-http-access';

function createContext(database: DatabaseConnection): AdminAuthContext | null {
  const credentials = readAdminCredentials(process.env.ADMIN_PASSWORD_HASH);
  const configuredOrigin = process.env.ADMIN_ORIGIN;
  if (!credentials || !configuredOrigin) {
    return null;
  }

  const url = URL.parse(configuredOrigin);
  if (!url || url.origin !== configuredOrigin) {
    return null;
  }
  const secure = url.protocol === 'https:';
  if (
    !secure &&
    (url.protocol !== 'http:' ||
      (url.hostname !== 'localhost' && !isLoopback(url.hostname.replace(/^\[|\]$/g, ''))))
  ) {
    return null;
  }

  return {
    origin: url.origin,
    secure,
    auth: new AdminAuth(new PostgresAdminAuthStore(new Sql(database)), credentials),
  };
}

@Module({
  imports: [DatabaseModule],
  controllers: [AdminAuthController],
  providers: [
    { provide: ADMIN_AUTH_CONTEXT, inject: [DATABASE], useFactory: createContext },
    AdminHttpAccess,
    AdminRequestGuard,
    AdminAuthGuard,
  ],
  exports: [AdminHttpAccess, AdminAuthGuard],
})
export class AdminAuthModule {}
