import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ApiController } from './api/api.controller.js';
import { Admins } from './auth/admins.service.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthService } from './auth/auth.service.js';
import { BotService } from './bot/bot.service.js';
import { RemindersService } from './bot/reminders.service.js';
import { Config } from './config.js';
import { Database } from './database.js';
import { StatsService } from './stats.service.js';

@Module({})
export class AppModule {
  static with(config: Config): DynamicModule {
    return {
      module: AppModule,
      imports: [JwtModule.register({ secret: config.jwtSecret })],
      controllers: [AuthController, ApiController],
      providers: [
        { provide: Config, useValue: config },
        Database, Admins, StatsService, AuthService, BotService, RemindersService,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
