import type { PageItems, Rect } from './types';

// Minimal structural type so both the browser and node pdf.js builds fit.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface Doc { numPages: number; getPage(n: number): Promise<any> }
export interface RawPage extends PageItems { rawImages: Rect[]; shapes: Rect[]; rotated: boolean }

type M = number[];
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

/** Bounding box of points under a matrix. */
function boxOf(points: [number, number][], m: M): Rect {
  const xs = points.map(([x, y]) => m[0] * x + m[2] * y + m[4]);
  const ys = points.map(([x, y]) => m[1] * x + m[3] * y + m[5]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** PDF images are painted on the unit square. */
const unitBox = (m: M) => boxOf([[0, 0], [1, 0], [0, 1], [1, 1]], m);

/** Bounding box of every separate piece of a path. */
function pathBoxes(ops: number[], coords: number[], OPS: Record<string, number>, m: M): Rect[] {
  const pieces: [number, number][][] = [];
  let k = 0;
  for (const op of ops) {
    if (op === OPS.rectangle) {
      const [x, y, w, h] = coords.slice(k, (k += 4));
      pieces.push([[x, y], [x + w, y], [x, y + h], [x + w, y + h]]);
      continue;
    }
    const n = op === OPS.moveTo || op === OPS.lineTo ? 1 : op === OPS.curveTo ? 3 : op === OPS.curveTo2 || op === OPS.curveTo3 ? 2 : 0;
    if (op === OPS.moveTo || !pieces.length) pieces.push([]);
    for (let i = 0; i < n; i++) pieces[pieces.length - 1].push([coords[k++], coords[k++]]);
  }
  return pieces.filter((p) => p.length > 1).map((p) => boxOf(p, m));
}

const isWhite = (c: unknown) => {
  const v = typeof c === 'string' ? [c] : Array.from((c ?? []) as ArrayLike<number | string>);
  return typeof v[0] === 'string' ? /^#?f{6}$/i.test(v[0]) : v.length >= 3 && v.slice(0, 3).every((n) => Number(n) > 250);
};

/** Walk the drawing operators and collect the position of every painted image and visible shape. */
function drawnRects(list: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>, base: M) {
  let m = base;
  let white = false; // current fill colour
  let path: Rect[] = [];
  const stack: M[] = [];
  const whites: boolean[] = [];
  const out: Rect[] = [];
  const shapes: Rect[] = [];
  const fills = [OPS.fill, OPS.eoFill];
  const strokes = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke];
  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i] as unknown[];
    if (fn === OPS.constructPath) path = pathBoxes(args[0] as number[], args[1] as number[], OPS, m);
    else if (strokes.includes(fn) || (fills.includes(fn) && !white)) shapes.push(...path);
    else if (fn === OPS.setFillRGBColor) white = isWhite(args);
    if (fn === OPS.save) {
      stack.push(m);
      whites.push(white);
    } else if (fn === OPS.restore) {
      m = stack.pop() ?? base;
      white = whites.pop() ?? false;
    } else if (fn === OPS.transform) m = mul(m, args as M);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(m);
      if (args?.[0]) m = mul(m, Array.from(args[0] as ArrayLike<number>));
    } else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() ?? base;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) out.push(unitBox(m));
  });
  return { rawImages: out, shapes };
}

/**
 * pdf.js returns runs of digits and punctuation as drawn, left to right. Inside Hebrew text that is
 * backwards: a list number "1." comes out as ".1". Put such runs back in reading order.
 */
export function toReadingOrder(str: string): string {
  if (/\p{L}/u.test(str) || !/\d/.test(str)) return str;
  return (str.match(/%?\d+(?:[.,:/\\-]\d+)*%?|\s+|[^\d\s]/g) ?? [str]).reverse().join('');
}

/** Called with the finished part of the work, from 0 to 1. */
export type Progress = (part: number) => void;

export async function extractItems(doc: Doc, OPS?: Record<string, number>, onProgress?: Progress): Promise<RawPage[]> {
  const out: RawPage[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const hebrew = (tc.items as any[]).some((i) => /[\u0590-\u05FF]/.test(i.str ?? ''));
    out.push({
      page: n,
      width: vp.width,
      height: vp.height,
      rotated: page.rotate % 360 !== 0,
      ...(OPS ? drawnRects(await page.getOperatorList(), OPS, vp.transform) : { rawImages: [], shapes: [] }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      items: (tc.items as any[])
        .filter((i) => typeof i.str === 'string')
        .map((i) => {
          const m = mul(vp.transform, i.transform);
          return { x: m[4], y: m[5], w: i.width, str: hebrew ? toReadingOrder(i.str) : i.str };
        }),
    });
    page.cleanup?.();
    onProgress?.(n / doc.numPages);
  }
  return out;
}
