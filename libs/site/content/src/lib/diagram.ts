/** How a box stands out: the part a picture is about, one that no longer counts, or neither. */
export type BoxKind = 'plain' | 'strong' | 'faded';

export interface DiagramBox {
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  text?: string;
  kind?: BoxKind;
}

export interface DiagramLine {
  /** Corners from start to end, `[x, y]`. */
  points: readonly (readonly [number, number])[];
  /** Without a head it only connects, such as the lifeline of a sequence. */
  arrow?: boolean;
  dashed?: boolean;
}

export interface DiagramLabel {
  x: number;
  y: number;
  text: string;
  /** Where the text lies seen from `x`; centred on it if left out. */
  align?: 'start' | 'middle' | 'end';
}

/**
 * A picture as data, drawn as SVG by `jost-diagram`. All are upright and
 * DIAGRAM_WIDTH wide, so their text is readable on a phone without a second
 * drawing; on a computer the explanation stands beside them.
 */
export interface Diagram {
  /** What it shows, in sentences, for whoever cannot see it. */
  alt: string;
  caption: string;
  height: number;
  boxes: readonly DiagramBox[];
  lines: readonly DiagramLine[];
  labels?: readonly DiagramLabel[];
}

export const DIAGRAM_WIDTH = 320;
