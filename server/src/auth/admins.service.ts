import { Injectable, Logger } from '@nestjs/common';
import { Config } from '../config.js';
import { Database } from '../database.js';

/**
 * Кто админ: ID из ADMIN_IDS и ники из ADMIN_USERNAMES.
 *
 * Ник закрепляется за первым аккаунтом, который с ним появился, дальше проверяется только ID:
 * освободившийся ник может занять посторонний.
 */
@Injectable()
export class Admins {
  private readonly log = new Logger('Admins');

  constructor(private readonly config: Config, private readonly db: Database) {}

  ids(): Set<number> {
    const ids = new Set(this.config.adminIds);
    for (const { username, user_id } of this.db.admins()) if (this.config.adminUsernames.has(username)) ids.add(user_id);
    return ids;
  }

  has(id: number): boolean {
    return this.ids().has(id);
  }

  /** Вызывается на каждое обновление от Telegram: только там ник достоверен. */
  recognize(id: number, username: string | undefined) {
    const name = username?.toLowerCase();
    if (!name || !this.config.adminUsernames.has(name) || this.config.adminIds.has(id)) return;
    if (this.db.claimAdmin(name, id)) this.log.log(`Админ @${name} узнан, ID ${id}`);
  }
}
