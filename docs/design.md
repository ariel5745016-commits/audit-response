# Safety audit response app — design (approved 2026-11-24)

## Intent
Field manager receives safety audit PDFs (traffic safety / work safety, same template). Needs to answer each finding fast from the phone (photo + status + note) and send back a clean response PDF. Today this is manual and slow.

## Goals
- Upload PDF -> findings extracted -> quick confirm/edit screen -> respond per finding -> export PDF.
- One or two taps per action. Big buttons. Hebrew, RTL, mobile first, works on desktop.
- Autosave; resume later. Report list with progress.

## Non-goals (MVP)
- Login, accounts, cloud sync (small team, each on own device).
- Server. AI extraction.

## Anti-goals
- Broken Hebrew in the exported PDF (reversed text, wrong number order).
- Long forms / complicated editing.

## Constraints / decisions (user)
- Users: small team, no login. Storage: local on device.
- No Claude API key. Free AI (Gemini) allowed later as optional fallback, key stored per device.
- Export PDF should resemble the original report layout.

## Approaches considered
1. **Static PWA, pdf.js extraction in browser, HTML -> canvas -> PDF export (chosen).** No server, offline, Hebrew rendered by the browser so RTL is correct. Cost: exported text is not selectable, larger file.
2. Server with Python extraction + server-side PDF (WeasyPrint). Better PDF text, but needs hosting and a backend; overkill for local, no-login use.
3. jsPDF/pdf-lib with embedded Hebrew font. Selectable text but no bidi support; high risk of broken Hebrew.

## Design
- Vite + React + TypeScript, single page, IndexedDB (idb-keyval) for reports, responses, images (Blob).
- Extraction: pdf.js `getTextContent` on pages with the findings table; cluster text items by x into columns (number | task type | owner | description | due date | repeat? | repeat count), rows anchored by the row-number column and the date column. Header: audit type, PR number, project name, report number; audit date from page 1.
- Confirm screen: editable list of extracted findings (description, due date, repeats), add/delete.
- Response sheet: photo (camera/gallery, resized to 1600px JPEG) auto-sets "טופל"; three status buttons; note + quick phrases.
- Export: hidden A4 HTML pages styled like the original (header bar, summary table, findings table with status, then per-finding pages with photos) -> html2canvas -> jsPDF. Download + Web Share API.

## Left to the builder
Exact column thresholds, styling details, later: original photos from checklist pages, repeat tracking across reports, work-safety variant check, Gemini fallback.
