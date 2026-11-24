import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { extractItems } from './extractItems';
import { parseReport, type ParsedReport } from './parseReport';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function parsePdfFile(file: File): Promise<ParsedReport> {
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data }).promise;
  try {
    return parseReport(await extractItems(doc));
  } finally {
    doc.destroy();
  }
}
