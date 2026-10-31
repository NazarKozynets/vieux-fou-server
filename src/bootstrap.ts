import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { RUNTIME_CONFIG } from './infrastructure/config/runtime-config.module';
import type { RuntimeConfig } from './infrastructure/config/runtime-config';
import { BusinessErrorFilter } from './presentation/http/business-error.filter';

export async function createApplication() {
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  const config = app.get<RuntimeConfig>(RUNTIME_CONFIG);
  app.setGlobalPrefix('api');
  app.use(helmet());
  app.enableCors({ origin: config.corsOrigins });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new BusinessErrorFilter());
  const document = SwaggerModule.createDocument(app, new DocumentBuilder()
    .setTitle('Vieux Fou Store API').setDescription('Catalog and demo checkout. No payment is collected.').setVersion('1.0.0').build());
  SwaggerModule.setup('api/docs', app, document, { ui: false, jsonDocumentUrl: '/api/openapi.json' });
  app.enableShutdownHooks();
  return { app, config, document };
}
