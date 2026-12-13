import type { PageItems, Rect } from './types';

// Minimal structural type so both the browser and node pdf.js builds fit.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export interface Doc { numPages: number; getPage(n: number): Promise<any> }
export interface RawPage extends PageItems { rawImages: Rect[]; rotated: boolean }

type M = number[];
const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

/** Bounding box of the unit square (where PDF images are painted) under a matrix. */
function unitBox(m: M): Rect {
  const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]];
  const ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Walk the drawing operators and collect the position of every painted image. */
function imageRects(list: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>, base: M): Rect[] {
  let m = base;
  const stack: M[] = [];
  const out: Rect[] = [];
  list.fnArray.forEach((fn, i) => {
    const args = list.argsArray[i] as unknown[];
    if (fn === OPS.save) stack.push(m);
    else if (fn === OPS.restore) m = stack.pop() ?? base;
    else if (fn === OPS.transform) m = mul(m, args as M);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(m);
      if (args?.[0]) m = mul(m, Array.from(args[0] as ArrayLike<number>));
    } else if (fn === OPS.paintFormXObjectEnd) m = stack.pop() ?? base;
    else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) out.push(unitBox(m));
  });
  return out;
}

export async function extractItems(doc: Doc, OPS?: Record<string, number>): Promise<RawPage[]> {
  const out: RawPage[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    out.push({
      page: n,
      width: vp.width,
      height: vp.height,
      rotated: page.rotate % 360 !== 0,
      rawImages: OPS ? imageRects(await page.getOperatorList(), OPS, vp.transform) : [],
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      items: (tc.items as any[])
        .filter((i) => typeof i.str === 'string')
        .map((i) => {
          const m = mul(vp.transform, i.transform);
          return { x: m[4], y: m[5], w: i.width, str: i.str };
        }),
    });
    page.cleanup?.();
  }
  return out;
}
