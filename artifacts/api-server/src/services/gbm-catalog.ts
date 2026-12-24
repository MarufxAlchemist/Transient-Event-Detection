/**
 * gbm-catalog.ts — Fermi GBM catalog values for a burst: T90 and light curves.
 *
 * Real-time GCN notices carry no T90. The GBM team measures it afterwards and
 * HEASARC publishes it, with its start time, in `fermigbrst`. `fermigtrig` lists
 * every trigger sooner, without a T90, and its name locates the trigger's
 * quicklook light curves.
 *
 * Matching is by trigger time alone. GBM triggers on about one burst a day, so
 * another falling inside the same few seconds is not a realistic coincidence.
 * No match means "not in the catalog", never a nearest guess.
 *
 * Only the trigger time is sent to HEASARC, and nothing here is written to
 * core.events: that table records what the notice said.
 */

const TAP_URL = "https://heasarc.gsfc.nasa.gov/xamin/vo/tap/sync";
const TRIGGER_FILES_URL = "https://heasarc.gsfc.nasa.gov/FTP/fermi/data/gbm/triggers";
const TIMEOUT_MS = 10_000;

export const MATCH_TOLERANCE_SECONDS = 10;

const SECONDS_PER_DAY = 86_400;
const MJD_UNIX_EPOCH = 40_587;

/** Quicklook products by energy band, as labelled on the plots themselves. */
const LIGHT_CURVE_PRODUCTS = [
  { id: "medres34", label: "44–300 keV" },
  { id: "medres12", label: "Below 44 keV" },
  { id: "medres567", label: "Above 300 keV" },
  { id: "all", label: "All detectors" },
] as const;

export interface GbmLightCurve {
  id: string;
  label: string;
  url: string;
}

export interface GbmBurst {
  triggerName: string;
  /** Null until the GBM team publishes it. */
  t90: number | null;
  t90Error: number | null;
  /** Start of the T90 interval, seconds from trigger. Often not zero. */
  t90Start: number | null;
  lightCurves: GbmLightCurve[];
}

export function toMjd(date: Date): number {
  return date.getTime() / 1000 / SECONDS_PER_DAY + MJD_UNIX_EPOCH;
}

export type TapRow = Record<string, string>;

/** Parse HEASARC's pipe-separated text output. Throws if it is anything else. */
export function parseTapText(text: string): TapRow[] {
  const lines = text.split(/\r?\n/);
  const header = lines.findIndex((l) => l.includes("|"));
  if (header < 0 || text.trimStart().startsWith("<")) {
    throw new Error("unexpected HEASARC response");
  }
  const columns = lines[header]!.split("|").map((c) => c.trim());
  const rows: TapRow[] = [];
  for (const line of lines.slice(header + 1)) {
    if (!line.includes("|")) break;
    const cells = line.split("|").map((c) => c.trim());
    rows.push(Object.fromEntries(columns.map((c, i) => [c, cells[i] ?? ""])));
  }
  return rows;
}

function num(value: string | undefined): number | null {
  if (value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function nearestRow(rows: TapRow[], mjd: number): TapRow | null {
  let best: { row: TapRow; offset: number } | null = null;
  for (const row of rows) {
    const time = num(row["trigger_time"]);
    if (time === null) continue;
    const offset = Math.abs(time - mjd) * SECONDS_PER_DAY;
    if (offset <= MATCH_TOLERANCE_SECONDS && (!best || offset < best.offset)) {
      best = { row, offset };
    }
  }
  return best?.row ?? null;
}

export function lightCurvesFor(triggerName: string): GbmLightCurve[] {
  const m = /^bn(\d{2})\d{7}$/.exec(triggerName);
  if (!m) return [];
  const dir = `${TRIGGER_FILES_URL}/20${m[1]}/${triggerName}/quicklook`;
  return LIGHT_CURVE_PRODUCTS.map((p) => ({
    id: p.id,
    label: p.label,
    url: `${dir}/glg_lc_${p.id}_${triggerName}.gif`,
  }));
}

export function buildBurst(burst: TapRow | null, trigger: TapRow | null): GbmBurst | null {
  const triggerName = burst?.["trigger_name"] || trigger?.["trigger_name"];
  if (!triggerName) return null;
  const t90 = num(burst?.["t90"]);
  const measured = t90 !== null && t90 > 0;
  return {
    triggerName,
    t90: measured ? t90 : null,
    t90Error: measured ? num(burst?.["t90_error"]) : null,
    t90Start: measured ? num(burst?.["t90_start"]) : null,
    lightCurves: lightCurvesFor(triggerName),
  };
}

async function queryTable(table: string, columns: string, mjd: number): Promise<TapRow | null> {
  const half = MATCH_TOLERANCE_SECONDS / SECONDS_PER_DAY;
  const params = new URLSearchParams({
    REQUEST: "doQuery",
    LANG: "ADQL",
    FORMAT: "text",
    QUERY:
      `SELECT ${columns} FROM ${table} WHERE trigger_time ` +
      `BETWEEN ${(mjd - half).toFixed(8)} AND ${(mjd + half).toFixed(8)}`,
  });
  const res = await fetch(`${TAP_URL}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HEASARC HTTP ${res.status}`);
  return nearestRow(parseTapText(await res.text()), mjd);
}

const CACHE_LIMIT = 500;
const TTL_WITH_T90_MS = 24 * 60 * 60 * 1000;
/** Short: the burst may be catalogued, or gain its T90, at any time. */
const TTL_INCOMPLETE_MS = 15 * 60 * 1000;
const cache = new Map<number, { burst: GbmBurst | null; expires: number }>();

/** The matching GBM burst, or null if the catalog has none. Throws if unreachable. */
export async function lookupGbmBurst(detectionTime: Date): Promise<GbmBurst | null> {
  const key = detectionTime.getTime();
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.burst;

  const mjd = toMjd(detectionTime);
  const [burstRow, triggerRow] = await Promise.all([
    queryTable("fermigbrst", "trigger_name, trigger_time, t90, t90_error, t90_start", mjd),
    queryTable("fermigtrig", "trigger_name, trigger_time", mjd),
  ]);
  const burst = buildBurst(burstRow, triggerRow);

  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, {
    burst,
    expires: Date.now() + (burst?.t90 != null ? TTL_WITH_T90_MS : TTL_INCOMPLETE_MS),
  });
  return burst;
}
