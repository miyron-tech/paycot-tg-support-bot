import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { IsString, MaxLength } from 'class-validator';
import type { CookieOptions, Request, Response } from 'express';
import { BotService } from '../bot/bot.service.js';
import { Config } from '../config.js';
import { Database } from '../database.js';
import { Public } from './auth.guard.js';
import { AuthService, type Tokens } from './auth.service.js';

const COOKIE = 'refresh';

class LoginDto {
  @IsString() @MaxLength(32) code: string;
}

/** Access-токен живёт в памяти страницы, refresh в httpOnly-cookie, недоступной скриптам. */
@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: Config,
    private readonly db: Database,
    private readonly bot: BotService,
  ) {}

  @Get('info')
  info() {
    return { bot: this.bot.username };
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() body: LoginDto, @Res({ passthrough: true }) res: Response) {
    return this.respond(this.auth.login(body.code), res);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respond(this.auth.refresh(req.cookies[COOKIE]), res);
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.auth.logout(req.cookies[COOKIE]);
    res.clearCookie(COOKIE, this.cookie());
  }

  private respond(tokens: Tokens, res: Response) {
    if (tokens.refresh) {
      res.cookie(COOKIE, tokens.refresh, { ...this.cookie(), expires: new Date(tokens.expires * 1000) });
    }
    const user = this.db.users().get(tokens.userId);
    return {
      accessToken: tokens.access,
      user: { id: tokens.userId, name: user?.name ?? `Админ ${tokens.userId}` },
      timezone: this.config.zone.name,
    };
  }

  private cookie(): CookieOptions {
    return { httpOnly: true, sameSite: 'strict', secure: this.config.secureCookie, path: '/api/auth' };
  }
}
