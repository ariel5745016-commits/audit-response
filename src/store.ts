import { createStore, get, set, del, values } from 'idb-keyval';
import type { Report } from './model';

const db = createStore('audit-response', 'reports');

export async function listReports(): Promise<Report[]> {
  const all = (await values(db)) as Report[];
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const getReport = (id: string) => get<Report>(id, db);
export const saveReport = (r: Report) => set(r.id, r, db);
export const deleteReport = (id: string) => del(id, db);

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* not supported */
  }
}
