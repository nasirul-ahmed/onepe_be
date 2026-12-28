import { ErrorCodes } from '@shared/constants/error-codes';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import type { DataSource } from 'typeorm';

/**
 * Shared SQL pieces for the back office (BO1+): IST day boundaries, time-zone-safe timestamps, money units and
 * keyset cursors.
 *
 * Times: most `createdAt` columns are `timestamp without time zone` holding UTC (filled by `now()` on a UTC database),
 * while `service_orders`, `user_sessions` and `cms_*` use `timestamptz`. node-postgres reads and writes naive
 * timestamps in the Node process's local zone (docs/important-issues.md I3), so this module never passes or reads
 * a JS Date: bounds go in as UTC text, and times come out as ISO text built in SQL.
 */

/** India has no daylight saving: IST is always UTC+05:30. */
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `2026-12-25` (an IST calendar day) → the UTC instant it starts, as `YYYY-MM-DD HH:MM:SS.mmm` text. */
export function istDayStartUtc(day: string): string {
  const match = DATE_RE.exec(day);
  if (!match) throw badFilter('Dates must look like 2026-12-25.');
  const [, y, m, d] = match.map(Number);
  const utcMidnight = Date.UTC(y, m - 1, d);
  if (new Date(utcMidnight).getUTCDate() !== d) throw badFilter(`${day} is not a real date.`);
  return utcText(utcMidnight - IST_OFFSET_MS);
}

/** The UTC instant just after an IST day ends (exclusive upper bound). */
export function istDayEndUtc(day: string): string {
  return utcText(Date.parse(istDayStartUtc(day).replace(' ', 'T') + 'Z') + DAY_MS);
}

/** Today's IST calendar date. */
export function istToday(now = Date.now()): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function utcText(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').replace('Z', '');
}

/** A column read as `timestamptz`, whatever its declared type. */
export function asUtc(column: string, naive: boolean): string {
  return naive ? `(${column} AT TIME ZONE 'UTC')` : column;
}

/** ISO-8601 UTC text with microseconds: exact (keyset cursors need it) and immune to the Node time zone. */
export function isoText(column: string, naive: boolean): string {
  return `to_char(${naive ? column : `${column} AT TIME ZONE 'UTC'`}, 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

/** A UTC text parameter in the column's own type, so the comparison can use the column's index. */
export function utcParam(placeholder: string, naive: boolean): string {
  return naive ? `${placeholder}::timestamp` : `(${placeholder}::timestamp AT TIME ZONE 'UTC')`;
}

/** Recharge orders keep rupees (`decimal(10,2)`); everything the back office returns is integer paise. */
export const rupeesColumnToPaise = (column: string) => `round(${column} * 100)::bigint`;

/** Rupees typed into a filter → integer paise. */
export function rupeesToPaiseFilter(rupees: number): number {
  return Math.round(rupees * 100);
}

/** Opaque keyset cursor: the last row's exact time and id. */
export interface Cursor {
  t: string;
  id: string;
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeCursor(raw?: string): Cursor | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (typeof parsed?.t === 'string' && typeof parsed?.id === 'string' && !Number.isNaN(Date.parse(parsed.t))) {
      return { t: parsed.t, id: parsed.id };
    }
  } catch {
    // fall through
  }
  throw badFilter('The page cursor is not valid; start from the first page.');
}

/** Cursor time (ISO with Z) → UTC text for `utcParam`. */
export const cursorUtc = (cursor: Cursor) => cursor.t.replace('T', ' ').replace('Z', '');

/** Collects `$n` parameters while a query is built. */
export class Params {
  readonly values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

export function badFilter(message: string) {
  return new NotValidClientError({ context: 'BackOffice', code: ErrorCodes.VALIDATION_ERROR, message });
}

/** pg returns bigint as text; amounts in paise stay well inside Number's exact range. */
export const toNumber = (value: unknown): number => (value === null || value === undefined ? 0 : Number(value));

/** The furthest row a numbered list opens, and the highest total it counts to. Keeps the slowest page near 0.1 s. */
export const MAX_LISTED_ROWS = 50_000;

export interface PageRequest {
  page: number;
  limit: number;
  /** `asOf` from the first page: later pages leave out newer rows, so nothing shifts while someone reads. */
  asOf?: string;
}

export interface NumberedPage<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  /** More than MAX_LISTED_ROWS match; `total` is that maximum. */
  totalCapped: boolean;
  asOf: string;
}

/** One list's SQL, shared by cursor pages and numbered pages. Both statements use the same `values`. */
export interface ListQuery {
  values: unknown[];
  rows: (take: number, offset?: number) => string;
  count: (cap: number) => string;
}

/** Runs one numbered page. `build` gets the `asOf` moment as UTC text; null means no row can match the filters. */
export async function numberedPage<T>(
  dataSource: DataSource,
  request: PageRequest,
  build: (asOfUtc: string) => ListQuery | null,
  map: (row: Record<string, unknown>) => T,
): Promise<NumberedPage<T>> {
  const { page, limit } = request;
  if (page * limit > MAX_LISTED_ROWS) {
    throw badFilter(`Only the newest ${MAX_LISTED_ROWS} rows can be opened. Choose a shorter date range.`);
  }
  if (request.asOf && Number.isNaN(Date.parse(request.asOf))) throw badFilter('asOf is not a valid time.');
  // The database's clock, because it also stamps createdAt.
  const asOf: string =
    request.asOf ?? (await dataSource.query(`SELECT ${isoText('clock_timestamp()', false)} AS now`))[0].now;

  const query = build(asOf.replace('T', ' ').replace('Z', ''));
  if (!query) return { items: [], page, limit, total: 0, totalCapped: false, asOf };

  const [rows, [{ count }]] = await Promise.all([
    dataSource.query(query.rows(limit, (page - 1) * limit), query.values),
    dataSource.query(query.count(MAX_LISTED_ROWS + 1), query.values),
  ]);
  return {
    items: rows.map(map),
    page,
    limit,
    total: Math.min(Number(count), MAX_LISTED_ROWS),
    totalCapped: Number(count) > MAX_LISTED_ROWS,
    asOf,
  };
}
