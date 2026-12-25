import { randomBytes, randomInt } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Config } from '../config.js';
import { Database } from '../database.js';

export const ACCESS_TTL = 30 * 60;
export const SESSION_TTL = 7 * 24 * 3600;
const CODE_TTL = 5 * 60;
/** Две вкладки могут обновить токен одновременно: вторая ещё пришлёт прежний. */
const ROTATION_GRACE = 60;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // без похожих 0/O и 1/I

interface Claims { sub: number; sid: string; typ: 'access' | 'refresh'; jti?: string }
export interface Tokens { access: string; refresh: string | null; expires: number; userId: number }

const now = () => Math.floor(Date.now() / 1000);
const randomId = () => randomBytes(16).toString('base64url');

@Injectable()
export class AuthService {
  private readonly codes = new Map<string, { userId: number; expires: number }>();

  constructor(
    private readonly jwt: JwtService,
    private readonly db: Database,
    private readonly config: Config,
  ) {}

  /** Одноразовый код входа, его выдаёт бот админу в личке. Прежний код админа перестаёт работать. */
  issueCode(userId: number): string {
    for (const [code, c] of this.codes) if (c.userId === userId || c.expires <= now()) this.codes.delete(code);
    const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    this.codes.set(code, { userId, expires: now() + CODE_TTL });
    return code;
  }

  login(input: string): Tokens {
    const code = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const found = this.codes.get(code);
    this.codes.delete(code);
    if (!found || found.expires <= now() || !this.config.adminIds.has(found.userId)) {
      throw new UnauthorizedException('Код не подошёл или устарел. Получите новый в боте командой /login.');
    }
    const [sid, jti, at] = [randomId(), randomId(), now()];
    const expires = at + SESSION_TTL;
    this.db.createSession({ id: sid, user_id: found.userId, expires, token: jti, previous: null, rotated: at });
    return this.tokens(found.userId, sid, jti, expires);
  }

  /** Меняет refresh-токен. Срок сессии не продлевается: неделя от входа. */
  refresh(token: string | undefined): Tokens {
    const claims = this.verify(token, 'refresh');
    const session = this.db.session(claims.sid)!;
    if (claims.jti === session.token) {
      const jti = randomId();
      this.db.rotateSession(session.id, jti, now());
      return this.tokens(session.user_id, session.id, jti, session.expires);
    }
    if (claims.jti === session.previous && now() - session.rotated < ROTATION_GRACE) {
      return this.tokens(session.user_id, session.id, null, session.expires);
    }
    // Старый токен после замены: его могли украсть, поэтому закрываем сессию целиком.
    this.db.deleteSession(session.id);
    throw new UnauthorizedException('Сессия закрыта, войдите заново.');
  }

  logout(token: string | undefined): void {
    try {
      this.db.deleteSession(this.verify(token, 'refresh').sid);
    } catch {
      // Сессии уже нет.
    }
  }

  /** Проверяет подпись, срок, тип, живую сессию и то, что человек всё ещё админ. */
  verify(token: string | undefined, typ: Claims['typ']): Claims {
    let claims: Claims;
    try {
      claims = this.jwt.verify<Claims>(token ?? '', { algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException('Нужно войти.');
    }
    const session = claims.typ === typ ? this.db.session(claims.sid) : undefined;
    if (!session || session.expires <= now() || !this.config.adminIds.has(session.user_id)) {
      throw new UnauthorizedException('Нужно войти.');
    }
    return claims;
  }

  private tokens(userId: number, sid: string, jti: string | null, expires: number): Tokens {
    const left = expires - now();
    return {
      userId,
      expires,
      access: this.jwt.sign({ sub: userId, sid, typ: 'access' }, { expiresIn: Math.min(ACCESS_TTL, left) }),
      refresh: jti && this.jwt.sign({ sub: userId, sid, jti, typ: 'refresh' }, { expiresIn: left }),
    };
  }
}
