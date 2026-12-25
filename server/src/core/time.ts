/** Перевод между unix-временем и местным временем пояса, с учётом перевода часов. */
export class Zone {
  private readonly format: Intl.DateTimeFormat;
  private readonly offsets = new Map<number, number>();

  constructor(readonly name: string) {
    this.format = new Intl.DateTimeFormat('en-US', {
      timeZone: name, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
  }

  /** Смещение от UTC в секундах. Часы переводят только на границе четверти часа, поэтому кэш по 15 минут. */
  offset(ts: number): number {
    const slot = Math.floor(ts / 900);
    let offset = this.offsets.get(slot);
    if (offset === undefined) {
      const p = Object.fromEntries(this.format.formatToParts(slot * 900_000).map((x) => [x.type, Number(x.value)]));
      offset = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - slot * 900;
      this.offsets.set(slot, offset);
    }
    return offset;
  }

  /** Номер местного дня от 1970-01-01. */
  day(ts: number): number {
    return Math.floor((ts + this.offset(ts)) / 86400);
  }

  /** Unix-время местных `minutes` минут от полуночи дня `day`. */
  at(day: number, minutes: number): number {
    const local = day * 86400 + minutes * 60;
    const before = this.offset(local - 86400);
    const after = this.offset(local + 86400);
    const first = local - before;
    if (before === after || this.offset(first) === before) return first;
    const second = local - after;
    return this.offset(second) === after ? second : first; // first: время попало в пропущенный час
  }
}

/** 0 = понедельник. */
export const weekday = (day: number) => (day + 3) % 7;

export const isoDate = (day: number) => new Date(day * 86400_000).toISOString().slice(0, 10);
