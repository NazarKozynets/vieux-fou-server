import { Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { RuntimeConfigModule, RUNTIME_CONFIG } from '../config/runtime-config.module';
import type { RuntimeConfig } from '../config/runtime-config';
import { openDatabase, type DatabaseConnection } from './database';

export const DATABASE = Symbol('Database');
@Injectable()
class DatabaseLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATABASE) private readonly database: DatabaseConnection) {}
  async onApplicationShutdown() {
    await this.database.close();
  }
}
@Module({
  imports: [RuntimeConfigModule],
  providers: [
    {
      provide: DATABASE,
      inject: [RUNTIME_CONFIG],
      useFactory: (config: RuntimeConfig) => openDatabase(config.database),
    },
    DatabaseLifecycle,
  ],
  exports: [DATABASE],
})
export class DatabaseModule {}
