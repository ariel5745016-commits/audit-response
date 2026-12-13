export interface TextItem { x: number; y: number; w: number; str: string }
/** Rectangle in PDF points, origin at the page's top-left corner. */
export interface Rect { x: number; y: number; w: number; h: number }
export interface PageItems { page: number; width: number; height: number; items: TextItem[] }
export interface PageLayout extends PageItems {
  /** Photos on the page; logos, page furniture and full-page backgrounds are excluded. */
  images: Rect[];
  /** Painted lines, frames and coloured areas. */
  shapes: Rect[];
  /** Heights of wide horizontal borders (table rows, frames), top to bottom: the natural places to cut. */
  borders: number[];
  /** Repeating page header ends here / repeating page footer starts here. */
  headerBottom: number;
  footerTop: number;
  /** False when the page cannot be cut and redrawn safely (rotated pages). */
  editable: boolean;
}
/** A point in the document's reading flow. */
export interface Pos { page: number; y: number }
/** The stretch of the document that belongs to one finding; `end` is exclusive. */
export interface Region { start: Pos; end: Pos }
