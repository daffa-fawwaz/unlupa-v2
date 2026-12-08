/**
 * Quran cross-device synchronization helpers.
 *
 * The API is the source of truth, but the UI is local-first: a device may hold
 * progress that PostgreSQL has not received yet (offline review, failed
 * request). These helpers merge a backend snapshot into the local page list
 * without discarding newer unsynced local progress.
 */

import { QuranPageItem, PageReviewLog, FSRSState } from "../types";

export interface BackendQuranPage {
  pageNumber: number | string;
  isActive?: boolean | null;
  status?: string | null;
  activatedAt?: string | null;
  mapanCelebrated?: boolean | null;
  stability?: number | null;
  difficulty?: number | null;
  reps?: number | null;
  lapses?: number | null;
  lastReview?: string | null;
  nextReview?: string | null;
  state?: string | null;
  reviewLogs?: BackendQuranReviewLog[] | null;
}

export interface BackendQuranReviewLog {
  id?: string;
  date?: string | null;
  rating?: number | null;
  previousInterval?: number | null;
  newInterval?: number | null;
  wasDue?: boolean | null;
  notes?: string | null;
  issueTypes?: string[] | null;
  problemAyahs?: string | null;
}

function timestampOf(value?: string | null): number {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function mapReviewLogs(logs: BackendQuranReviewLog[]): PageReviewLog[] {
  return logs
    .filter((log) => log && log.rating)
    .map((log) => ({
      id: log.id || Math.random().toString(36).substring(7),
      date: log.date ? new Date(log.date).toISOString() : new Date().toISOString(),
      rating: log.rating as 1 | 2 | 3,
      previousInterval: Number(log.previousInterval) || 0,
      newInterval: Number(log.newInterval) || 0,
      wasDue: Boolean(log.wasDue),
      notes: log.notes || undefined,
      issueTypes: Array.isArray(log.issueTypes)
        ? (log.issueTypes as PageReviewLog["issueTypes"])
        : undefined,
      problemAyahs: log.problemAyahs || undefined,
    }));
}

function mapBackendPage(
  local: QuranPageItem,
  backend: BackendQuranPage,
): QuranPageItem {
  const status: QuranPageItem["status"] =
    backend.status === "MASTERED_FOR_NOW"
      ? "mastered_for_now"
      : backend.isActive
        ? "active"
        : "inactive";

  return {
    ...local,
    pageNumber: Number(local.pageNumber),
    isActive: Boolean(backend.isActive),
    status,
    activatedAt: backend.activatedAt
      ? new Date(backend.activatedAt).toISOString()
      : local.activatedAt,
    mapanCelebrated: Boolean(backend.mapanCelebrated),
    fsrsData: {
      stability: Number(backend.stability) || 0,
      difficulty: Number(backend.difficulty) || 10.0,
      reps: Number(backend.reps) || 0,
      lapses: Number(backend.lapses) || 0,
      lastReview: backend.lastReview
        ? new Date(backend.lastReview).toISOString()
        : null,
      nextReview: backend.nextReview
        ? new Date(backend.nextReview).toISOString()
        : null,
      state: (backend.state ? backend.state.toLowerCase() : "new") as FSRSState["state"],
    },
    reviewLogs: Array.isArray(backend.reviewLogs)
      ? mapReviewLogs(backend.reviewLogs)
      : local.reviewLogs || [],
  };
}

/**
 * Merge an authoritative backend snapshot into the local 604-page list.
 *
 * Rule: whichever side has the newer `lastReview` wins for FSRS/status fields.
 * A newer local review means the mutation has not reached the server yet, so it
 * must survive the merge and stay queued for a retry.
 */
export function mergeBackendQuranPages(
  localPages: QuranPageItem[],
  backendPages: BackendQuranPage[],
): QuranPageItem[] {
  if (!Array.isArray(backendPages) || backendPages.length === 0) {
    return localPages;
  }

  const byPageNumber = new Map<number, BackendQuranPage>();
  for (const page of backendPages) {
    const pageNumber = Number(page?.pageNumber);
    if (Number.isInteger(pageNumber)) byPageNumber.set(pageNumber, page);
  }

  return localPages.map((local) => {
    const backend = byPageNumber.get(Number(local.pageNumber));
    if (!backend) return local;

    const localLastReview = timestampOf(local.fsrsData?.lastReview);
    const backendLastReview = timestampOf(backend.lastReview);
    if (localLastReview > backendLastReview) return local;

    return mapBackendPage(local, backend);
  });
}

/**
 * Network failures, timeouts, rate limits and 5xx responses are worth retrying.
 * A 4xx response means the server will reject the mutation again, so keeping it
 * in the queue would block every later sync.
 */
export function isRetryableSyncError(error: unknown): boolean {
  const status = Number(
    (error as { status?: number; statusCode?: number } | null)?.status ??
      (error as { statusCode?: number } | null)?.statusCode ??
      0,
  );
  if (status === 0) return true;
  return status === 408 || status === 429 || status >= 500;
}
