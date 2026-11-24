# Audit Response MVP Implementation Plan

> Execution: native (user said "approved, start").

**Goal:** Mobile-first Hebrew PWA: upload audit PDF, extract findings, confirm, respond (photo/status/note), autosave, export Hebrew PDF resembling the original.

**Architecture:** Vite + React + TS static app. pdf.js text items with positions -> table parser. IndexedDB via idb-keyval. Export: A4 HTML pages -> html2canvas -> jsPDF (JPEG pages).

**Tech Stack:** vite, react, typescript, pdfjs-dist@4, idb-keyval, html2canvas, jspdf, vitest.

**Spec:** docs/design.md

## Global Constraints
- All UI `dir="rtl"`, lang `he`. Font: Heebo (bundled via @fontsource/heebo so export works offline).
- Images resized to 1600px long side, JPEG q=0.8.
- Status values: `done` (טופל), `partial` (טופל חלקית), `notdone` (לא טופל), none = ללא מענה.
- Photo added -> status becomes `done` automatically.
- Quick phrases: "בוצע בהתאם להנחיה", "הוזמן ציוד, יושלם עד", "ממתין לקבלן משנה", "לא רלוונטי לשלב העבודה".

## Review Focus
1. Findings table spanning page breaks (row continues on next page) -> rows must not merge or split.
2. Description lines with mixed numbers ("123 + 456") -> word order preserved, numbers not reversed in export.
3. Large phone photos (12MP, EXIF rotation) -> resized, upright (createImageBitmap with imageOrientation 'from-image').
4. PDF without a recognizable table -> clear Hebrew error + empty confirm screen to add findings manually.
5. Reopening the app mid-response -> all responses and photos restored.

## Files
- `src/pdf/textItems.ts` — `loadTextItems(data: ArrayBuffer): Promise<PageItems[]>`; `PageItems = {page:number, width:number, height:number, items: {x:number,y:number,w:number,str:string}[]}` (y from top).
- `src/pdf/parseReport.ts` — `parseReport(pages: PageItems[]): ParsedReport`.
- `src/model.ts` — types `Finding`, `Report`, `Response`, `Status`.
- `src/store.ts` — idb-keyval: `listReports`, `getReport`, `saveReport`, `deleteReport`.
- `src/image.ts` — `resizeImage(file: File): Promise<Blob>`.
- `src/export/ExportDoc.tsx` + `src/export/exportPdf.ts` — `exportPdf(report): Promise<Blob>`.
- `src/ui/*` — ReportList, ConfirmScreen, ReportScreen, FindingSheet.

### Task 1: Parser (TDD against sample.pdf, node)
- Test `parseReport.test.ts`: on `../sample.pdf`, compare the header, finding count, due dates, repeat counts and tidied text with `../sample.expected.json`. Both files stay outside the repo because the sample is a real report.
- Algorithm: header from page 1 lines (group by y ±3, sort x desc). Table pages = pages containing header word "הליקוי" at y<220 or continuing rows until checklist ("רשימת הבדיקות"). Row anchors = items x>480 matching /^\d+$/. Row band = [anchor.y-2, nextAnchor.y-2) on same page; last row band ends at page bottom. Columns by x center: desc 270-365, date 200-280 (/\d\d\.\d\d\.\d{4}/), repeat? 140-190 (כן/לא), count 60-110.
### Task 2: App shell, store, list, upload, confirm screen
### Task 3: Report screen + finding sheet (photo, status, note, phrases), autosave
### Task 4: Export PDF + share/download
### Task 5: E2E in browser on sample, produce PDF, inspect pages visually
