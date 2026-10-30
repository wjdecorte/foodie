/** Tiny WCAG 2.x contrast helpers (test utilities; no dependencies). */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const UNSUPPORTED = (s: string) =>
  new Error(`Unsupported colour "${s}"; expected #rgb, #rrggbb, #rrggbbaa, rgb(r g b / a) or rgba(r, g, b, a)`);

/** Parses #rgb, #rrggbb, #rrggbbaa, `rgb(r g b / a)` and `rgba(r, g, b, a)`. */
export function parseColor(input: string): Rgba {
  const s = input.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m?.[1]) {
    const [r, g, b] = [...m[1]].map((c) => parseInt(c + c, 16)) as [number, number, number];
    return { r, g, b, a: 1 };
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (m?.[1]) {
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  }
  m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*([0-9.]+)\s*)?\)$/i.exec(s);
  if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
  throw UNSUPPORTED(input);
}

/** Alpha-composites `fg` over an opaque `bg`; returns an opaque #rrggbb. */
export function composite(fg: string, bg: string): string {
  const f = parseColor(fg);
  const b = parseColor(bg);
  if (b.a !== 1) throw new Error(`Background "${bg}" must be opaque`);
  const mix = (x: number, y: number) => Math.round(x * f.a + y * (1 - f.a));
  const hex = (n: number) => n.toString(16).padStart(2, "0");
  return `#${hex(mix(f.r, b.r))}${hex(mix(f.g, b.g))}${hex(mix(f.b, b.b))}`.toUpperCase();
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.x relative luminance of an opaque colour. */
export function relativeLuminance(color: string): number {
  const { r, g, b, a } = parseColor(color);
  if (a !== 1) throw new Error(`Colour "${color}" is translucent; composite() it over its background first`);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2.x contrast ratio (1..21), order independent. Both colours must be opaque. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
