import { createStore, get, set, del, values } from 'idb-keyval';
import type { Report } from './model';

const db = createStore('audit-response', 'reports');
// Uploaded PDFs live apart from the reports, so saving a note does not rewrite megabytes.
const files = createStore('audit-response-files', 'sources');

/** Reports whose last save failed, usually because the device is full. Kept in memory until a save succeeds. */
const unsaved = new Map<string, Report>();
const watchers = new Set<() => void>();
const changed = () => watchers.forEach((w) => w());
/** Whether something is not saved, in the shape React's useSyncExternalStore expects. */
export const saveState = {
  subscribe: (w: () => void) => {
    watchers.add(w);
    return () => void watchers.delete(w);
  },
  failed: () => unsaved.size > 0,
};

export async function listReports(): Promise<Report[]> {
  const all = ((await values(db)) as Report[]).map((r) => unsaved.get(r.id) ?? r);
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const getReport = async (id: string) => unsaved.get(id) ?? (await get<Report>(id, db));

/** Rejects when the device refuses to store the report; it stays in memory and is tried again. */
export async function saveReport(r: Report) {
  try {
    await set(r.id, r, db);
    unsaved.delete(r.id);
  } catch (e) {
    console.error(e);
    unsaved.set(r.id, r);
    throw e;
  } finally {
    changed();
  }
}

export async function deleteReport(id: string) {
  await Promise.all([del(id, db), del(id, files)]);
  unsaved.delete(id);
  changed();
  // There may be room now for what could not be saved before.
  await Promise.allSettled([...unsaved.values()].map(saveReport));
}

/** The uploaded PDF; missing for reports saved by earlier versions. */
export const getSource = (id: string) => get<Blob>(id, files);
export const saveSource = (id: string, pdf: Blob) => set(id, pdf, files);

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* not supported */
  }
}
