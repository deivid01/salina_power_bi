import { appendFile, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  metricNames,
  type Check,
  type Incident,
  type Level,
  type MetricName,
  type Point,
  type Range,
  type Series,
} from './types';

/* O histórico fica em arquivo próprio, e não no PostgreSQL, para continuar durante uma queda do banco. */
const minute = 60000;
const keepMinutes = 7 * 1440;
// São Paulo está três horas atrás de UTC; os intervalos longos começam em hora local redonda.
const localShift = 180;
const ranges: Record<Range, { step: number; count: number }> = {
  '1h': { step: 1, count: 60 },
  '24h': { step: 15, count: 96 },
  '7d': { step: 120, count: 84 },
};

async function lines(path: string) {
  try {
    return (await readFile(path, 'utf8')).split('\n').filter(Boolean);
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return [];
    throw error;
  }
}
async function replace(path: string, content: string) {
  await writeFile(path + '.new', content, { mode: 0o640 });
  await rename(path + '.new', path);
}

export type Sample = Partial<Record<MetricName, number | null>>;
export class History {
  private current: { t: number; sums: Map<MetricName, { total: number; count: number }> } | null =
    null;
  // Pontos vencidos que ainda ocupam o arquivo.
  private discarded = 0;
  private constructor(
    private file: string,
    private points: Point[],
  ) {}

  static async open(folder: string, now = Date.now()) {
    const file = join(folder, 'history.jsonl');
    const oldest = Math.floor(now / minute) - keepMinutes;
    const stored = await lines(file);
    const points = stored.flatMap((line) => {
      try {
        const point = JSON.parse(line) as Point;
        return Number.isInteger(point.t) && point.t >= oldest ? [point] : [];
      } catch {
        // A VM pode ter desligado no meio de uma gravação.
        return [];
      }
    });
    const history = new History(file, points);
    if (points.length !== stored.length) await history.rewrite();
    return history;
  }

  private rewrite() {
    this.discarded = 0;
    return replace(this.file, this.points.map((point) => JSON.stringify(point) + '\n').join(''));
  }

  private average(): Point {
    const { t, sums } = this.current!;
    const values = [...sums].map(([name, { total, count }]) => [
      name,
      Math.round((total / count) * 1000) / 1000,
    ]);
    return { t, ...Object.fromEntries(values) };
  }

  async add(now: number, sample: Sample) {
    const t = Math.floor(now / minute);
    if (this.current && this.current.t !== t) await this.close();
    this.current ??= { t, sums: new Map() };
    for (const name of metricNames) {
      const value = sample[name];
      if (value == null || !Number.isFinite(value)) continue;
      const sum = this.current.sums.get(name) ?? { total: 0, count: 0 };
      this.current.sums.set(name, { total: sum.total + value, count: sum.count + 1 });
    }
  }

  async close() {
    if (!this.current) return;
    const point = this.average();
    this.current = null;
    this.points.push(point);
    while (this.points[0].t < point.t - keepMinutes) {
      this.points.shift();
      this.discarded++;
    }
    if (this.discarded >= 1440) await this.rewrite();
    else await appendFile(this.file, JSON.stringify(point) + '\n', { mode: 0o640 });
  }

  series(range: Range, now = Date.now()): Series {
    const { step, count } = ranges[range];
    const bucketOf = (t: number) => Math.floor((t - localShift) / step);
    const last = bucketOf(Math.floor(now / minute));
    const first = last - count + 1;
    const sums = metricNames.map(() => new Float64Array(count));
    const counts = metricNames.map(() => new Uint32Array(count));
    for (const point of this.current ? [...this.points, this.average()] : this.points) {
      const index = bucketOf(point.t) - first;
      if (index < 0 || index >= count) continue;
      metricNames.forEach((name, m) => {
        const value = point[name];
        if (value === undefined) return;
        sums[m][index] += value;
        counts[m][index]++;
      });
    }
    const label = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      ...(range === '7d'
        ? { day: '2-digit', month: '2-digit', hour: '2-digit' }
        : { hour: '2-digit', minute: '2-digit' }),
    });
    return {
      labels: Array.from({ length: count }, (_, i) => {
        const text = label.format(((first + i) * step + localShift) * minute);
        return range === '7d' ? text.replace(', ', ' ') + 'h' : text;
      }),
      values: Object.fromEntries(
        metricNames.map((name, m) => [
          name,
          Array.from(counts[m], (n, i) =>
            n ? String(Math.round((sums[m][i] / n) * 100) / 100) : null,
          ),
        ]),
      ) as Series['values'],
    };
  }
}

const confirmations = 2;
const keepIncidents = 200;
const rank: Record<Level, number> = { ok: 0, unknown: 0, warning: 1, critical: 2 };
/* Uma ocorrência só abre ou fecha depois de duas medições iguais, para não registrar oscilações. */
export class Incidents {
  private changing = new Map<string, { since: string; count: number }>();
  private constructor(
    private file: string,
    private items: Incident[],
  ) {}

  static async open(folder: string) {
    const file = join(folder, 'incidents.json');
    let items: Incident[] = [];
    try {
      items = JSON.parse((await lines(file)).join('\n') || '[]');
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
    return new Incidents(file, items);
  }

  list() {
    return this.items;
  }

  async update(checks: Check[], now: Date) {
    let changed = false;
    for (const { id, label, level, detail } of checks) {
      if (level === 'unknown') continue;
      const open = this.items.find((item) => item.id === id && !item.end);
      if (Boolean(open) === (level !== 'ok')) {
        this.changing.delete(id);
        if (open && rank[level] > rank[open.level]) {
          Object.assign(open, { level, detail });
          changed = true;
        }
        continue;
      }
      const change = this.changing.get(id) ?? { since: now.toISOString(), count: 0 };
      change.count++;
      this.changing.set(id, change);
      if (change.count < confirmations) continue;
      this.changing.delete(id);
      changed = true;
      if (open) open.end = change.since;
      else this.items.unshift({ id, label, level, detail, start: change.since, end: null });
    }
    if (!changed) return;
    this.items = this.items.filter((item, i) => !item.end || i < keepIncidents);
    await replace(this.file, JSON.stringify(this.items));
  }
}
