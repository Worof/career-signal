import type { Dimension } from "@/lib/constants";

/**
 * Parser for the analytics file LinkedIn lets members download (Analytics → Export, .xlsx) or the same data saved as CSV.
 * It is deliberately TOLERANT: it looks for recognisable tables and labelled values anywhere in any sheet, because the
 * exact layout varies by export type and changes over time. Everything it finds is shown to the user for review before import.
 */

export type Cell = string | number | boolean | Date | null | undefined;
export type Sheets = Record<string, Cell[][]>;

export interface ParsedSegment { dimension: Dimension; name: string; percentage: number | null; member_count: number | null; estimated: boolean }
export interface ParsedPost { url: string | null; publishedAt: string | null; impressions: number | null; engagements: number | null }

export interface ParsedExport {
  period: { start: string | null; end: string | null };
  metrics: { impressions: number | null; members_reached: number | null; reactions: number | null; comments: number | null; reposts: number | null; engagements: number | null };
  segments: ParsedSegment[];
  posts: ParsedPost[];
  detected: string[];
  warnings: string[];
}

/* ───────── cell helpers ───────── */

const norm = (v: Cell) => (typeof v === "string" ? v.trim().toLowerCase().replace(/\s+/g, " ") : "");

export function toNumber(v: Cell): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/,/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number): string | null => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};

/** Accepts Date, ISO, M/D/YYYY (LinkedIn's US format; D/M/YYYY if the first part is > 12) and "Oct 1, 2026". */
export function toISODate(v: Cell): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  if (typeof v !== "string") return null;
  const t = v.trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) {
    const a = +m[1]!, b = +m[2]!;
    let y = +m[3]!;
    if (y < 100) y += 2000;
    return a > 12 ? iso(y, b, a) : iso(y, a, b);
  }
  m = t.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/);
  if (m) return MONTHS[m[1]!.toLowerCase()] ? iso(+m[3]!, MONTHS[m[1]!.toLowerCase()]!, +m[2]!) : null;
  return null;
}

const DATE_PART = String.raw`(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|[A-Za-z]{3,9}\.? \d{1,2},? \d{4})`;
const RANGE_RE = new RegExp(`${DATE_PART}\\s*(?:-|–|—|to)\\s*${DATE_PART}`, "i");

/* ───────── demographics ───────── */

const CATEGORY_MAP: Array<[RegExp, Dimension | "ignore"]> = [
  [/company size/, "ignore"],
  [/job title|^title/, "job_title"],
  [/seniority|career level/, "seniority"],
  [/industr/, "industry"],
  [/location|geograph|region|countr|cit(y|ies)/, "location"],
  [/compan/, "company"],
];

function mapCategory(label: string): Dimension | "ignore" | null {
  const l = label.toLowerCase();
  for (const [re, d] of CATEGORY_MAP) if (re.test(l)) return d;
  return null;
}

function parsePercent(v: Cell): { value: number | null; estimated: boolean; raw: number | null; textual: boolean } {
  if (typeof v === "number") return { value: v, estimated: false, raw: v, textual: false };
  if (typeof v !== "string") return { value: null, estimated: false, raw: null, textual: false };
  const t = v.trim();
  const lt = t.match(/^<\s*(\d+(?:\.\d+)?)\s*%?$/);
  if (lt) return { value: Number(lt[1]) / 2, estimated: true, raw: null, textual: true }; // "<1%" → ~0.5, flagged as estimated
  const pct = t.match(/^(\d+(?:[.,]\d+)?)\s*%$/);
  if (pct) return { value: Number(pct[1]!.replace(",", ".")), estimated: false, raw: null, textual: true };
  const n = toNumber(t);
  return { value: n, estimated: false, raw: n, textual: false };
}

/* ───────── main ───────── */

type Row = Cell[];

function findTables(rows: Row[], needs: (headers: string[]) => boolean): Array<{ headerIndex: number; headers: string[]; body: Row[] }> {
  const out: Array<{ headerIndex: number; headers: string[]; body: Row[] }> = [];
  for (let i = 0; i < rows.length; i++) {
    const headers = (rows[i] ?? []).map(norm);
    if (!needs(headers)) continue;
    const body: Row[] = [];
    for (let j = i + 1; j < rows.length; j++) {
      const r = rows[j] ?? [];
      if (r.every((c) => c === null || c === undefined || c === "")) break; // table ends at the first blank row
      body.push(r);
    }
    out.push({ headerIndex: i, headers, body });
  }
  return out;
}

export function parseLinkedInExport(sheets: Sheets): ParsedExport {
  const result: ParsedExport = {
    period: { start: null, end: null },
    metrics: { impressions: null, members_reached: null, reactions: null, comments: null, reposts: null, engagements: null },
    segments: [], posts: [], detected: [], warnings: [],
  };
  const sheetNames = Object.keys(sheets);

  // 1) labelled totals + period text, anywhere
  const labels: Array<[RegExp, keyof ParsedExport["metrics"]]> = [
    [/^impressions$/, "impressions"],
    [/^(members reached|unique views|unique impressions)$/, "members_reached"],
    [/^(reactions|likes)$/, "reactions"],
    [/^comments$/, "comments"],
    [/^(reposts|shares|reshares)$/, "reposts"],
    [/^engagements?$/, "engagements"],
  ];
  for (const name of sheetNames) {
    for (const row of sheets[name] ?? []) {
      const label = norm(row[0]);
      if (label) {
        for (const [re, key] of labels) {
          if (re.test(label) && result.metrics[key] === null) {
            const val = row.slice(1).map(toNumber).find((x) => x !== null);
            if (val !== undefined && val !== null) {
              result.metrics[key] = val;
              result.detected.push(`${key.replace("_", " ")}: ${val.toLocaleString("en-US")} (sheet “${name}”)`);
            }
          }
        }
      }
      if (!result.period.start) {
        for (const c of row) {
          if (typeof c !== "string") continue;
          const m = c.match(RANGE_RE);
          if (m) {
            const a = toISODate(m[1]!), b = toISODate(m[2]!);
            if (a && b) { result.period = { start: a <= b ? a : b, end: a <= b ? b : a }; result.detected.push(`period: ${result.period.start} → ${result.period.end}`); }
          }
        }
      }
    }
  }

  // 2) daily engagement table
  for (const name of sheetNames) {
    const tables = findTables(sheets[name] ?? [], (h) => h.includes("date") && h.some((x) => x.startsWith("impression")));
    for (const t of tables) {
      const di = t.headers.indexOf("date");
      const ii = t.headers.findIndex((x) => x.startsWith("impression"));
      const ei = t.headers.findIndex((x) => x.startsWith("engagement"));
      let imp = 0, eng = 0, n = 0, min: string | null = null, max: string | null = null, hasEng = false;
      for (const r of t.body) {
        const d = toISODate(r[di]);
        const iv = toNumber(r[ii]);
        if (!d || iv === null) continue;
        n++; imp += iv;
        if (ei >= 0) { const ev = toNumber(r[ei]); if (ev !== null) { eng += ev; hasEng = true; } }
        if (!min || d < min) min = d;
        if (!max || d > max) max = d;
      }
      if (n > 0) {
        if (result.metrics.impressions === null) result.metrics.impressions = imp;
        else if (result.metrics.impressions !== imp) result.warnings.push(`Daily impressions add up to ${imp.toLocaleString("en-US")} but the summary says ${result.metrics.impressions.toLocaleString("en-US")}. The summary value was kept.`);
        if (hasEng && result.metrics.engagements === null) result.metrics.engagements = eng;
        if (!result.period.start) result.period = { start: min, end: max };
        result.detected.push(`${n} daily rows in “${name}” (${min} → ${max})`);
      }
    }
  }

  // 3) top posts (tables can be side by side, each starting with a "Post URL" column)
  const posts = new Map<string, ParsedPost>();
  for (const name of sheetNames) {
    const rows = sheets[name] ?? [];
    for (let i = 0; i < rows.length; i++) {
      const headers = (rows[i] ?? []).map(norm);
      const starts = headers.map((h, idx) => (/^post (url|link)$/.test(h) ? idx : -1)).filter((x) => x >= 0);
      if (starts.length === 0) continue;
      starts.forEach((s, k) => {
        const end = starts[k + 1] ?? headers.length;
        const col = (re: RegExp) => { const idx = headers.slice(s, end).findIndex((h) => re.test(h)); return idx < 0 ? -1 : s + idx; };
        const dateCol = col(/publish|date/), impCol = col(/^impressions?/), engCol = col(/^engagements?/);
        for (let j = i + 1; j < rows.length; j++) {
          const r = rows[j] ?? [];
          if (r.every((c) => c === null || c === undefined || c === "")) break;
          const url = typeof r[s] === "string" ? (r[s] as string).trim() : null;
          if (!url) continue;
          const key = url;
          const cur = posts.get(key) ?? { url, publishedAt: null, impressions: null, engagements: null };
          if (dateCol >= 0) cur.publishedAt = cur.publishedAt ?? toISODate(r[dateCol]);
          if (impCol >= 0) cur.impressions = cur.impressions ?? toNumber(r[impCol]);
          if (engCol >= 0) cur.engagements = cur.engagements ?? toNumber(r[engCol]);
          posts.set(key, cur);
        }
      });
    }
  }
  result.posts = [...posts.values()].slice(0, 100);
  if (result.posts.length) result.detected.push(`${result.posts.length} top posts`);

  // 4) demographics: Category | Value | Percentage
  const byDim = new Map<Dimension, ParsedSegment[]>();
  const ignored = new Set<string>();
  for (const name of sheetNames) {
    const tables = findTables(sheets[name] ?? [], (h) => h.some((x) => /^(category|demographic)/.test(x)) && h.includes("value") && h.some((x) => x.startsWith("percent") || x === "%"));
    for (const t of tables) {
      const ci = t.headers.findIndex((x) => /^(category|demographic)/.test(x));
      const vi = t.headers.indexOf("value");
      const pi = t.headers.findIndex((x) => x.startsWith("percent") || x === "%");
      const fractional = new Map<Dimension, number[]>();
      const pending: Array<{ d: Dimension; seg: ParsedSegment; raw: number | null }> = [];
      for (const r of t.body) {
        const cat = typeof r[ci] === "string" ? (r[ci] as string) : "";
        const val = typeof r[vi] === "string" ? (r[vi] as string).trim() : "";
        if (!cat || !val) continue;
        const d = mapCategory(cat);
        if (d === null) { ignored.add(cat); continue; }
        if (d === "ignore") { ignored.add(cat); continue; }
        const p = parsePercent(r[pi]);
        if (p.value === null) continue;
        const seg: ParsedSegment = { dimension: d, name: val, percentage: p.value, member_count: null, estimated: p.estimated };
        pending.push({ d, seg, raw: p.textual ? null : p.raw });
        if (!p.textual && p.raw !== null) (fractional.get(d) ?? fractional.set(d, []).get(d)!).push(p.raw);
      }
      // Excel stores 12.5% as 0.125. If a whole category looks like fractions of 1, convert and say so.
      const asFraction = new Set<Dimension>();
      for (const [d, vals] of fractional) if (vals.length && Math.max(...vals) <= 1 && vals.reduce((a, b) => a + b, 0) <= 1.2) asFraction.add(d);
      for (const { d, seg, raw } of pending) {
        if (raw !== null && asFraction.has(d)) seg.percentage = Math.round(raw * 10000) / 100;
        (byDim.get(d) ?? byDim.set(d, []).get(d)!).push(seg);
      }
      if (asFraction.size) result.warnings.push("Percentages stored as fractions (e.g. 0.18) were converted to percent (18%). Check the numbers match LinkedIn.");
    }
  }
  for (const [d, segs] of byDim) {
    const clipped = segs.map((s) => ({ ...s, percentage: s.percentage !== null ? Math.min(100, Math.max(0, s.percentage)) : null }));
    result.segments.push(...clipped);
    result.detected.push(`${clipped.length} ${d.replace("_", " ")} segments`);
  }
  if (ignored.size) result.warnings.push(`Skipped categories CareerSignal doesn't use: ${[...ignored].join(", ")}.`);

  /* sanity */
  if (result.metrics.impressions === null && result.metrics.members_reached === null && result.segments.length === 0 && result.posts.length === 0) {
    result.warnings.push("Nothing recognisable was found. Make sure this is the file from LinkedIn’s Analytics → Export button.");
  }
  if (!result.period.start) result.warnings.push("The reporting period could not be detected — enter it manually.");
  if (result.metrics.engagements !== null) result.warnings.push("The export gives total engagements, not reactions/comments/reposts separately, so engagement rate by impressions stays unavailable until you enter those three.");
  return result;
}

/* ───────── CSV ───────── */

/** Minimal RFC-4180 CSV reader (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): Cell[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows.map((r) => r.map((c) => (c === "" ? null : c)));
}
