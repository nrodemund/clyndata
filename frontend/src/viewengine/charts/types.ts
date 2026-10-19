/** Normalized series handed to every plot renderer (uPlot, Plotly, ...). */
export interface ChartSeries {
  key: string;
  label: string;
  unit?: string;
  color: string;
  chart: 'line' | 'bar';
  dash: boolean;
  axis: 'left' | 'right';
  /** key of another series; the area between both is filled (e.g. systolic/diastolic) */
  connectTo?: string;
  normalRange?: [number, number];
  /** [epoch ms (UTC), value] */
  points: [number, number | null][];
}

export interface ChartOptions {
  title?: string;
  height?: number;
  legend?: boolean;
  axes?: { left?: { label?: string }; right?: { label?: string } };
  /** fixed x range [from, to] in epoch ms (the context's time range), so stacked plots align */
  xRange?: [number, number];
  /** cursor sync group: plots with the same key share the crosshair (default "clyndata") */
  sync?: string | false;
}

/** Theme colors from CSS variables (light / dark). */
export function themeColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return { text: v('--cd-text', '#0f172a'), muted: v('--cd-muted', '#64748b'), grid: v('--cd-border', '#e2e8f0') };
}

/** "#dc2626" + alpha → rgba() */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}
