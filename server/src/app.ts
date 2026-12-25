import { join } from 'node:path';
import { type NestApplicationOptions, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import type { Config } from './config.js';

export async function createApp(config: Config, options: NestApplicationOptions = {}) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.with(config), options);
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.enableShutdownHooks();

  const https = config.secureCookie;
  app.use(helmet({
    hsts: https,
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: https ? [] : null } },
  }));
  app.use(cookieParser());
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Дашборд: имена файлов в assets содержат хеш, остальные адреса открывает index.html.
  app.useStaticAssets(join(config.webDir, 'assets'), { prefix: '/assets', immutable: true, maxAge: '1y', fallthrough: false });
  app.useStaticAssets(config.webDir, { index: false });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!['GET', 'HEAD'].includes(req.method) || req.path === '/api' || req.path.startsWith('/api/')) return next();
    res.sendFile('index.html', { root: config.webDir, cacheControl: false }, (error) => error && next(error));
  });
  return app;
}
