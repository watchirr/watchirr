import { removeSeriesSeasons, type AcquireFn, type AcquireOpts, type ArrError, type DropFn, type LibraryLookup } from "./arr.ts";
import type { Store } from "./auth.ts";
import { defaultDelete, defaultGet, defaultPut, type HttpDelete, type HttpGet, type HttpPut } from "./connect.ts";
import type { JellyfinError, ProgressLookup } from "./jellyfin.ts";
import type { HouseholdSettings } from "./settings.ts";
import { num, str } from "./settings.ts";
import {
  isTitleKind,
  titleCoverage,
  type CoverageResult,
  type KindFilter,
  type SearchError,
  type Title,
  type TitleKind,
} from "./tmdb.ts";

export const WATCHLIST_META = "watchlist";

export type PaidHit = { id: number; name: string };

export type WatchlistItem = {
  title: Title;
  services: PaidHit[];
  shouldAcquire: boolean;
  inLibrary: boolean;
  watched: boolean;
  addedAt: number;
};

export type WatchlistView = "all" | "covered" | "library";

export type WatchlistSection = "all" | "unwatched" | "watched";

export type CoverageLookup = (title: Title) => Promise<CoverageResult>;

export type AddError = SearchError | ArrError;

export type AddResult =
  | { ok: true; item: WatchlistItem; acquired: boolean; existed: boolean }
  | { ok: false; error: AddError };

export type Acquire = AcquireFn;
export type Drop = DropFn;

// ponytail: default ports for tests / covered-only paths.
export const noopAcquire: Acquire = async () => ({ ok: true });
export const noopDrop: Drop = async () => ({ ok: true });
export const neverInLibrary: LibraryLookup = async () => ({ ok: true, inLibrary: false });

export function parseWatchlistView(value: unknown, paidServiceCount = 1): WatchlistView {
  if (value === "library") return "library";
  if (value === "covered" && paidServiceCount > 0) return "covered";
  return "all";
}

export function parseWatchlistSection(value: unknown): WatchlistSection {
  if (value === "watched") return "watched";
  if (value === "unwatched" || value === "still") return "unwatched";
  return "all";
}

export function filterItems(items: WatchlistItem[], view: WatchlistView): WatchlistItem[] {
  if (view === "covered") return items.filter((i) => !i.shouldAcquire && !i.inLibrary);
  // Legacy rows may still have shouldAcquire after Acquire; treat those as *arr path too.
  if (view === "library") return items.filter((i) => i.inLibrary || i.shouldAcquire);
  return items;
}

export function byKind(items: WatchlistItem[], kind: KindFilter): WatchlistItem[] {
  return kind === "all" ? items : items.filter((i) => i.title.kind === kind);
}

/** Right-panel watch status: All / Not watched / Watched. */
export function sectionItems(items: WatchlistItem[], section: WatchlistSection): WatchlistItem[] {
  if (section === "watched") return items.filter((i) => i.watched);
  if (section === "unwatched") return items.filter((i) => !i.watched);
  return items;
}

export function sectionCounts(items: WatchlistItem[]): Record<WatchlistSection, number> {
  return {
    all: items.length,
    unwatched: sectionItems(items, "unwatched").length,
    watched: sectionItems(items, "watched").length,
  };
}

export function filterCounts(items: WatchlistItem[]): Record<WatchlistView, number> {
  return {
    all: items.length,
    covered: filterItems(items, "covered").length,
    library: filterItems(items, "library").length,
  };
}

function paidHit(raw: unknown): PaidHit | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = num(o.id);
  const name = str(o.name);
  return id && name ? { id, name } : null;
}

function titleFrom(raw: unknown): Title | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const tmdbId = num(o.tmdbId);
  const kind = o.kind;
  const name = str(o.name);
  if (!tmdbId || !isTitleKind(kind) || !name) return null;
  const yearRaw = o.year;
  const year =
    typeof yearRaw === "number" && Number.isInteger(yearRaw) && yearRaw > 0
      ? yearRaw
      : num(yearRaw);
  return {
    tmdbId,
    kind,
    name,
    year: year && year >= 1000 ? year : null,
    posterPath: str(o.posterPath) || null,
  };
}

function itemFrom(raw: unknown): WatchlistItem | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const title = titleFrom(o.title);
  if (!title) return null;
  const services = Array.isArray(o.services)
    ? o.services.map(paidHit).filter((s): s is PaidHit => Boolean(s))
    : [];
  const addedAt =
    typeof o.addedAt === "number" && Number.isFinite(o.addedAt) ? o.addedAt : Date.now();
  const inLibrary = o.inLibrary === true;
  const watched = o.watched === true;
  const uncovered = o.shouldAcquire === true || (o.shouldAcquire !== false && services.length === 0);
  // In Library skips Acquire — never treat as "to queue".
  const shouldAcquire = uncovered && !inLibrary;
  return { title, services, shouldAcquire, inLibrary, watched, addedAt };
}

export function parseItems(raw: string | null | undefined): WatchlistItem[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    const out: WatchlistItem[] = [];
    const seen = new Set<string>();
    for (const row of v) {
      const item = itemFrom(row);
      if (!item) continue;
      const key = `${item.title.kind}:${item.title.tmdbId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

export function serializeItems(items: WatchlistItem[]): string {
  return JSON.stringify(items);
}

export async function listItems(store: Store): Promise<WatchlistItem[]> {
  const items = parseItems(await store.getMeta(WATCHLIST_META));
  return items.sort((a, b) => b.addedAt - a.addedAt);
}

export async function findItem(
  store: Store,
  tmdbId: number,
  kind: TitleKind,
): Promise<WatchlistItem | null> {
  return (await listItems(store)).find((i) => i.title.tmdbId === tmdbId && i.title.kind === kind) ?? null;
}

async function putItems(store: Store, items: WatchlistItem[]): Promise<void> {
  await store.setMeta(WATCHLIST_META, serializeItems(items));
}

export async function saveItem(store: Store, item: WatchlistItem): Promise<void> {
  const items = await listItems(store);
  const next = items.filter(
    (i) => !(i.title.tmdbId === item.title.tmdbId && i.title.kind === item.title.kind),
  );
  next.push(item);
  await putItems(store, next);
}

export function tmdbCoverageLookup(
  settings: Pick<HouseholdSettings, "tmdbApiKey" | "country" | "paidServiceIds">,
  get?: Parameters<typeof titleCoverage>[4],
): CoverageLookup {
  return (title) =>
    titleCoverage(settings.tmdbApiKey, title, settings.country, settings.paidServiceIds, get);
}

export type LibraryImportResult = { added: number; alreadyOnList: number };

/**
 * Library Import: Watchlist-only Items from Titles already In Library (*arr).
 * Never runs Streaming Coverage or Acquire — do not route through addTitle.
 */
export async function importLibraryTitles(
  store: Store,
  titles: Title[],
): Promise<LibraryImportResult> {
  const items = await listItems(store);
  const seen = new Set(items.map((i) => `${i.title.kind}:${i.title.tmdbId}`));
  let added = 0;
  let alreadyOnList = 0;
  let dirty = false;
  const now = Date.now();
  const next = [...items];

  for (const title of titles) {
    if (!title.tmdbId) continue;
    const key = `${title.kind}:${title.tmdbId}`;
    if (seen.has(key)) {
      alreadyOnList += 1;
      // Re-run backfills posters when Library Import previously stored null.
      if (title.posterPath) {
        const i = next.findIndex((row) => `${row.title.kind}:${row.title.tmdbId}` === key);
        if (i >= 0 && !next[i].title.posterPath) {
          next[i] = { ...next[i], title: { ...next[i].title, posterPath: title.posterPath } };
          dirty = true;
        }
      }
      continue;
    }
    next.push({
      title,
      services: [],
      shouldAcquire: false,
      inLibrary: true,
      watched: false,
      addedAt: now,
    });
    seen.add(key);
    added += 1;
  }

  if (added > 0 || dirty) await putItems(store, next);
  return { added, alreadyOnList };
}

/**
 * Watchlist application seam: create Item, resolve Streaming Coverage, Acquire or expand seasons.
 * Covered → no Acquire. Uncovered + not In Library → Acquire once.
 * Uncovered + In Library + TV seasons → expand monitored seasons (no double-queue).
 */
export async function addTitle(
  store: Store,
  title: Title,
  deps: {
    coverage: CoverageLookup;
    inLibrary?: LibraryLookup;
    acquire?: Acquire;
  },
  opts?: AcquireOpts,
): Promise<AddResult> {
  const existing = await findItem(store, title.tmdbId, title.kind);
  if (existing) return { ok: true, item: existing, acquired: false, existed: true };

  const cov = await deps.coverage(title);
  if (!cov.ok) return { ok: false, error: cov.error };

  const covered = cov.services.length > 0;
  let inLibrary = false;
  let acquired = false;
  const seasons = opts?.seasons ?? [];

  if (!covered) {
    const lib = await (deps.inLibrary ?? neverInLibrary)(title);
    if (!lib.ok) return { ok: false, error: lib.error };
    inLibrary = lib.inLibrary;
    if (!inLibrary) {
      const acq = await (deps.acquire ?? noopAcquire)(title, opts);
      if (!acq.ok) return { ok: false, error: acq.error };
      acquired = true;
      // Acquire puts the Title on *arr (monitored) — In Library per glossary.
      inLibrary = true;
    } else if (title.kind === "tv" && seasons.length > 0) {
      const acq = await (deps.acquire ?? noopAcquire)(title, opts);
      if (!acq.ok) return { ok: false, error: acq.error };
      acquired = true;
    }
  }

  const item: WatchlistItem = {
    title,
    services: cov.services,
    shouldAcquire: !covered && !inLibrary,
    inLibrary,
    watched: false,
    addedAt: Date.now(),
  };
  await saveItem(store, item);
  return { ok: true, item, acquired, existed: false };
}

/**
 * Expand seasons on a Watchlist TV Item already In Library (Sonarr PUT; no Remove).
 */
export async function expandSeasons(
  store: Store,
  tmdbId: number,
  seasons: number[],
  deps: { acquire?: Acquire },
): Promise<AddResult> {
  const existing = await findItem(store, tmdbId, "tv");
  if (!existing) return { ok: false, error: "not-found" };
  if (seasons.length === 0) return { ok: false, error: "missing-seasons" };
  const acq = await (deps.acquire ?? noopAcquire)(existing.title, { seasons });
  if (!acq.ok) return { ok: false, error: acq.error };
  const item = { ...existing, inLibrary: true, shouldAcquire: false };
  await saveItem(store, item);
  return { ok: true, item, acquired: true, existed: true };
}

/**
 * Season Remove on a TV Item already In Library. The Item stays, even when nothing remains monitored.
 * deleteFiles drops only the chosen seasons' episode files; keep-files unmonitors and leaves disk alone.
 */
export async function removeSeasons(
  store: Store,
  tmdbId: number,
  seasons: number[],
  deleteFiles: boolean,
  settings: HouseholdSettings,
  get: HttpGet = defaultGet,
  put: HttpPut = defaultPut,
  del: HttpDelete = defaultDelete,
): Promise<{ ok: true } | { ok: false; error: ArrError }> {
  const existing = await findItem(store, tmdbId, "tv");
  if (!existing?.inLibrary) return { ok: false, error: "not-found" };
  return removeSeriesSeasons(settings, tmdbId, seasons, deleteFiles, get, put, del);
}

/**
 * Manual Household Watched. Does not touch *arr / disk (ADR 0014 / glossary).
 */
export async function markWatched(
  store: Store,
  tmdbId: number,
  kind: TitleKind,
): Promise<WatchlistItem | null> {
  const existing = await findItem(store, tmdbId, kind);
  if (!existing) return null;
  if (existing.watched) return existing;
  const item = { ...existing, watched: true };
  await saveItem(store, item);
  return item;
}

export type SyncJellyfinResult =
  | { ok: true; marked: number; alreadyWatched: number; noMatch: number }
  | { ok: false; error: JellyfinError };

/**
 * Poll Jellyfin progress into Household Watched. No *arr delete.
 * Marks existing Watchlist Items only — never creates Items.
 */
export async function syncJellyfinWatched(
  store: Store,
  deps: { progress: ProgressLookup },
): Promise<SyncJellyfinResult> {
  const result = await deps.progress();
  if (!result.ok) return { ok: false, error: result.error };
  if (result.progressed.length === 0) {
    return { ok: true, marked: 0, alreadyWatched: 0, noMatch: 0 };
  }

  const hits = new Set(result.progressed.map((p) => `${p.kind}:${p.tmdbId}`));
  const items = await listItems(store);
  const onList = new Set(items.map((i) => `${i.title.kind}:${i.title.tmdbId}`));
  let marked = 0;
  let alreadyWatched = 0;
  const next = items.map((item) => {
    const key = `${item.title.kind}:${item.title.tmdbId}`;
    if (!hits.has(key)) return item;
    if (item.watched) {
      alreadyWatched += 1;
      return item;
    }
    marked += 1;
    return { ...item, watched: true };
  });
  let noMatch = 0;
  for (const p of result.progressed) {
    if (!onList.has(`${p.kind}:${p.tmdbId}`)) noMatch += 1;
  }
  if (marked > 0) await putItems(store, next);
  return { ok: true, marked, alreadyWatched, noMatch };
}

/**
 * Refresh In Library from *arr. Promotes Watchlist Items already on Radarr/Sonarr
 * (including Acquire rows stuck with shouldAcquire). Never demotes.
 */
export async function syncArrLibrary(store: Store, titles: Title[]): Promise<number> {
  if (titles.length === 0) return 0;
  const hits = new Set(titles.map((t) => `${t.kind}:${t.tmdbId}`));
  const items = await listItems(store);
  let promoted = 0;
  const next = items.map((item) => {
    if (item.inLibrary) return item;
    if (!hits.has(`${item.title.kind}:${item.title.tmdbId}`)) return item;
    promoted += 1;
    return { ...item, inLibrary: true, shouldAcquire: false };
  });
  if (promoted > 0) await putItems(store, next);
  return promoted;
}

/**
 * Keeper Acquire: Acquire a covered Watchlist Item that is not yet In Library.
 * Covered + not In Library → Acquire once, flip to inLibrary: true, shouldAcquire: false.
 * Already In Library → error, no Acquire.
 * Uncovered (shouldAcquire: true) → error, no Acquire.
 */
export async function keeperAcquire(
  store: Store,
  tmdbId: number,
  kind: TitleKind,
  deps: { acquire?: Acquire },
  opts?: AcquireOpts,
): Promise<AddResult> {
  const existing = await findItem(store, tmdbId, kind);
  if (!existing) return { ok: false, error: "not-found" };
  if (existing.inLibrary) return { ok: false, error: "already-in-library" };
  if (existing.shouldAcquire) return { ok: false, error: "uncovered" };
  const acq = await (deps.acquire ?? noopAcquire)(existing.title, opts);
  if (!acq.ok) return { ok: false, error: acq.error };
  const item = { ...existing, inLibrary: true, shouldAcquire: false };
  await saveItem(store, item);
  return { ok: true, item, acquired: true, existed: true };
}

/**
 * Admin Remove: drop *arr+files when In Library or was Acquired; Watchirr-only if streaming-only.
 * keepFiles skips the *arr drop so disk copies stay (re-add sees In Library, no re-Acquire).
 * Watched does not call this. Re-add after success is a fresh addTitle.
 */
export async function removeTitle(
  store: Store,
  tmdbId: number,
  kind: TitleKind,
  deps?: { drop?: Drop; keepFiles?: boolean },
): Promise<{ ok: true } | { ok: false; error: ArrError }> {
  const existing = await findItem(store, tmdbId, kind);
  if (!existing) return { ok: true };
  if (!deps?.keepFiles && (existing.inLibrary || existing.shouldAcquire)) {
    const dropped = await (deps?.drop ?? noopDrop)(existing.title);
    if (!dropped.ok) return dropped;
  }
  const items = await listItems(store);
  await putItems(
    store,
    items.filter((i) => !(i.title.tmdbId === tmdbId && i.title.kind === kind)),
  );
  return { ok: true };
}
