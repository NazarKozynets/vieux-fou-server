import { Module } from '@nestjs/common';
import { readRuntimeConfig } from './runtime-config';

export const RUNTIME_CONFIG = Symbol('RuntimeConfig');
@Module({
  providers: [{ provide: RUNTIME_CONFIG, useFactory: readRuntimeConfig }],
  exports: [RUNTIME_CONFIG],
})
export class RuntimeConfigModule {}
