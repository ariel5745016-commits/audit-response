import type { Region } from './pdf/types';

export type Status = 'done' | 'partial' | 'notdone';

export interface Finding {
  id: string;
  num: number;
  taskType: string;
  owner: string;
  description: string;
  dueDate: string;
  isRepeat: boolean;
  repeatCount: number;
  /** Where the finding sits in the original PDF; missing when it could not be located. */
  region?: Region;
  /** The auditor's own photos, cropped from the original pages. */
  originals?: Blob[];
}

export interface Photo {
  id: string;
  blob: Blob;
}

export interface FindingResponse {
  status?: Status;
  note: string;
  photos: Photo[];
  answeredAt?: string; // ISO
}

export interface ReportHeader {
  auditType: string;
  projectNumber: string;
  projectName: string;
  reportNumber: string;
  auditDate: string;
}

export interface Report {
  id: string;
  createdAt: string;
  fileName: string;
  confirmed: boolean;
  header: ReportHeader;
  findings: Finding[];
  /** Doubts raised while reading the PDF, shown on the confirm screen. */
  warnings?: string[];
  /** The PDF has pictures of pages and no text, so nothing can be read from it. */
  scanned?: boolean;
  responses: Record<string, FindingResponse>;
}

export const STATUS_LABEL: Record<Status, string> = {
  done: 'טופל',
  partial: 'טופל חלקית',
  notdone: 'לא טופל',
};

export const QUICK_PHRASES = [
  'בוצע בהתאם להנחיה',
  'הוזמן ציוד, יושלם עד',
  'ממתין לקבלן משנה',
  'לא רלוונטי לשלב העבודה',
];

/** A longer note would not fit on one page of the exported report. */
export const MAX_NOTE = 1500;

export function emptyResponse(): FindingResponse {
  return { note: '', photos: [] };
}

export function summarize(r: Report) {
  const s = { done: 0, partial: 0, notdone: 0, none: 0, total: r.findings.length };
  for (const f of r.findings) {
    const st = r.responses[f.id]?.status;
    if (st) s[st]++;
    else s.none++;
  }
  return s;
}

export const isAnswered = (r?: FindingResponse): r is FindingResponse =>
  !!r && !!(r.status || r.note.trim() || r.photos.length);

/** Name of the exported PDF, without characters that a device refuses in a file name. */
export function exportName(r: Report) {
  const { reportNumber, projectNumber, projectName } = r.header;
  const about = `${reportNumber} ${projectNumber}`.trim() || projectName || r.fileName.replace(/\.pdf$/i, '');
  return `מענה ${about}`.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 100) + '.pdf';
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export function formatDate(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}
