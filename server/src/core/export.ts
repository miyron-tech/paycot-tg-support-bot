/** Разбор экспорта чата из Telegram Desktop (result.json или zip с ним). */
import { unzipSync } from 'fflate';
import { type Msg, needsReply } from './metrics.js';

const MAX_JSON_BYTES = 400 * 1024 * 1024;

export class ImportFailed extends Error {}

export interface ChatExport {
  chatId: number;
  title: string;
  messages: Msg[];
  users: Map<number, string>;
}

function unzip(data: Uint8Array): Uint8Array {
  let tooBig = false;
  let files: Uint8Array[];
  try {
    files = Object.values(
      unzipSync(data, {
        filter: (f) => {
          if (!f.name.endsWith('.json')) return false;
          tooBig ||= f.originalSize > MAX_JSON_BYTES;
          return !tooBig;
        },
      }),
    );
  } catch {
    throw new ImportFailed('Не удалось распаковать архив.');
  }
  if (tooBig) throw new ImportFailed('JSON в архиве слишком большой.');
  if (files.length !== 1) throw new ImportFailed('В архиве должен быть ровно один JSON-файл.');
  return files[0];
}

function plain(text: unknown): string {
  if (Array.isArray(text)) return text.map((t) => (typeof t === 'string' ? t : String(t?.text ?? ''))).join('');
  return typeof text === 'string' ? text : '';
}

function int(value: unknown): number {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(n)) throw new TypeError('not an integer');
  return n as number;
}

export function parseExport(data: Uint8Array): ChatExport {
  if (data[0] === 0x50 && data[1] === 0x4b) data = unzip(data);
  let root: any;
  try {
    root = JSON.parse(new TextDecoder().decode(data));
  } catch {
    throw new ImportFailed('Это не JSON. При экспорте выберите формат JSON, а не HTML.');
  }
  if (!root || !Array.isArray(root.messages) || root.id === undefined) {
    throw new ImportFailed('Это не экспорт одного чата из Telegram Desktop.');
  }
  const supergroup = root.type === 'private_supergroup' || root.type === 'public_supergroup';
  if (!supergroup && root.type !== 'private_group') {
    throw new ImportFailed(`Поддерживаются только группы, а это «${root.type}».`);
  }
  try {
    const chatId = -(int(root.id) + (supergroup ? 1e12 : 0));
    const out: ChatExport = { chatId, title: String(root.name || chatId), messages: [], users: new Map() };
    for (const m of root.messages) {
      const sender = String(m.from_id ?? '');
      // channelNNN: анонимный админ или канал, конкретного человека не узнать
      if (m.type !== 'message' || !sender.startsWith('user')) continue;
      const userId = int(sender.slice(4));
      out.users.set(userId, String(m.from || out.users.get(userId) || userId));
      out.messages.push({
        chatId,
        id: int(m.id),
        userId,
        ts: int(m.date_unixtime),
        replyTo: m.reply_to_message_id == null ? null : int(m.reply_to_message_id),
        needsReply: needsReply(plain(m.text), m.media_type === 'sticker'),
      });
    }
    return out;
  } catch {
    throw new ImportFailed('Неожиданная структура экспорта. Обновите Telegram Desktop.');
  }
}
