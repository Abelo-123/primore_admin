// Brand colors drive BOTH the customer Mini App and this admin panel.
// applyBrandTheme() writes CSS variables on <html>; index.css and inline
// styles reference var(--brand-primary) / var(--brand-secondary) /
// var(--accent*) so the whole admin chrome follows the chosen colors.
import { BRAND_COLORS_KEY, scopedLocalGet, scopedLocalSet } from './reseller';

export const DEFAULT_BRAND_PRIMARY = '#ffd700';
export const DEFAULT_BRAND_SECONDARY = '#00f5d4';

export function normalizeHex(value: string | undefined | null, fallback: string): string {
  const v = (value || '').trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(v) ? v : fallback;
}

function rgb(hex: string): [number, number, number] {
  const c = normalizeHex(hex, '#000000');
  return [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
}
function toHex([r, g, b]: [number, number, number]): string {
  return '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
}
export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Black or white, whichever reads better on top of `hex`. */
export function readableTextOn(hex: string): string {
  return luminance(hex) > 0.32 ? '#080d19' : '#ffffff';
}
/** Lighten a brand color until it is readable as text on the dark admin bg. */
export function readableOnDark(hex: string): string {
  let color = rgb(hex);
  for (let i = 0; i < 12 && luminance(toHex(color)) < 0.18; i++) {
    color = color.map(v => v + (255 - v) * 0.22) as [number, number, number];
  }
  return toHex(color);
}

// Brand cache is scoped per reseller (see reseller.ts); the primore build
// still migrates/mirrors the legacy unscoped key for rollback safety.

export function applyBrandTheme(primaryRaw?: string | null, secondaryRaw?: string | null, cache = true) {
  const primary = normalizeHex(primaryRaw, DEFAULT_BRAND_PRIMARY);
  const secondary = normalizeHex(secondaryRaw, DEFAULT_BRAND_SECONDARY);
  const root = document.documentElement.style;
  root.setProperty('--brand-primary', primary);
  root.setProperty('--brand-secondary', secondary);
  root.setProperty('--on-brand-primary', readableTextOn(primary));
  root.setProperty('--on-brand-secondary', readableTextOn(secondary));
  root.setProperty('--accent', readableOnDark(primary));
  root.setProperty('--accent-hover', readableOnDark(secondary));
  root.setProperty('--accent-glow', hexToRgba(primary, 0.16));
  root.setProperty('--accent-glow-soft', hexToRgba(primary, 0.07));
  root.setProperty('--secondary-glow', hexToRgba(secondary, 0.16));
  root.setProperty('--accent-gradient', `linear-gradient(135deg, ${primary}, ${secondary})`);
  root.setProperty('--border-color', hexToRgba(primary, 0.18));
  root.setProperty('--border-active', hexToRgba(primary, 0.5));
  root.setProperty('--shadow-glow', `0 0 20px ${hexToRgba(primary, 0.22)}`);
  if (cache) {
    try { scopedLocalSet(BRAND_COLORS_KEY, JSON.stringify({ primary, secondary })); } catch { /* ignore */ }
  }
  return { primary, secondary };
}

/** Apply last saved colors before settings load (login screen included). */
export function applyCachedBrandTheme() {
  try {
    const raw = scopedLocalGet(BRAND_COLORS_KEY);
    if (raw) {
      const { primary, secondary } = JSON.parse(raw);
      applyBrandTheme(primary, secondary, false);
      return;
    }
  } catch { /* ignore */ }
  applyBrandTheme(DEFAULT_BRAND_PRIMARY, DEFAULT_BRAND_SECONDARY, false);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(normalizeHex(a, '#000000')), luminance(normalizeHex(b, '#ffffff'))]
    .sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
export function isLightColor(hex: string): boolean {
  return luminance(normalizeHex(hex, '#000000')) > 0.35;
}
/** Keep an intentional color when readable; otherwise blend toward black/white. */
export function ensureContrast(color: string | undefined | null, bg: string, min = 4.5, fallback?: string): string {
  const bgHex = normalizeHex(bg, '#080d19');
  let current = rgb(normalizeHex(color || fallback || readableTextOn(bgHex), readableTextOn(bgHex)));
  if (contrastRatio(toHex(current), bgHex) >= min) return toHex(current);
  const target: [number, number, number] = isLightColor(bgHex) ? [0, 0, 0] : [255, 255, 255];
  for (let i = 0; i < 24 && contrastRatio(toHex(current), bgHex) < min; i++) {
    current = current.map((v, j) => v + (target[j] - v) * 0.16) as [number, number, number];
  }
  return toHex(current);
}
export function mutedOn(bg: string): string {
  return ensureContrast(isLightColor(bg) ? '#78716c' : '#94a3b8', bg, 4.5);
}
