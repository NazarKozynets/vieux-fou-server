import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { RUNTIME_CONFIG } from './infrastructure/config/runtime-config.module';
import type { RuntimeConfig } from './infrastructure/config/runtime-config';
import { BusinessErrorFilter } from './presentation/http/business-error.filter';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Server } from 'node:http';
import { writeLimiter } from './infrastructure/http/write-limiter';

export async function createApplication() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn'],
    abortOnError: false,
    rawBody: true,
  });
  const config = app.get<RuntimeConfig>(RUNTIME_CONFIG);
  app.setGlobalPrefix('api');
  app.use(helmet());
  app.enableCors({ origin: config.corsOrigins });
  app.useBodyParser('json', { limit: '16kb' });
  app.useBodyParser('urlencoded', { extended: false, limit: '16kb' });
  app.use(['/api/orders', '/api/newsletter'], writeLimiter(config.writeLimitPerMinute));
  // Bank callbacks need their own authenticated delivery path: browser write
  // admission must not discard a genuine payment confirmation as HTTP 429.
  app.use(
    ['/api/payments/session', '/api/payments/status'],
    writeLimiter(config.writeLimitPerMinute),
  );
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new BusinessErrorFilter());
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Vieux Fou Store API')
      .setDescription(
        'Catalog, Ukrainian branch delivery and bank-hosted checkout. Payment is confirmed by authenticated bank callbacks.',
      )
      .setVersion('1.0.0')
      .build(),
  );
  SwaggerModule.setup('api/docs', app, document, {
    ui: false,
    jsonDocumentUrl: '/api/openapi.json',
  });
  app.enableShutdownHooks();
  const server: Server = app.getHttpServer();
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  return { app, config, document };
}
