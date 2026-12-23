import { XNode, parseXml, kids, first } from './xml';

export interface Theme {
  colors: Record<string, string>;
  major?: string;
  minor?: string;
}

export function parseTheme(xml?: string): Theme {
  const th: Theme = { colors: {} };
  if (!xml) return th;
  const root = parseXml(xml);
  const els = first(root, 'a:themeElements');
  const clr = first(els, 'a:clrScheme');
  for (const c of kids(clr)) {
    const name = c.n.replace('a:', '');
    const v = first(c, 'a:srgbClr')?.a['val'] ?? first(c, 'a:sysClr')?.a['lastClr'];
    if (v) th.colors[name] = v.toUpperCase();
  }
  const fonts = first(els, 'a:fontScheme');
  th.major = first(first(fonts, 'a:majorFont'), 'a:latin')?.a['typeface'];
  th.minor = first(first(fonts, 'a:minorFont'), 'a:latin')?.a['typeface'];
  return th;
}

const THEME_ALIAS: Record<string, string> = {
  text1: 'dk1', background1: 'lt1', text2: 'dk2', background2: 'lt2',
  dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2',
  hyperlink: 'hlink', followedHyperlink: 'folHlink',
};

function hex2rgb(h: string): [number, number, number] {
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgb2hex(r: number, g: number, b: number): string {
  const f = (x: number) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
  return (f(r) + f(g) + f(b)).toUpperCase();
}

export function resolveColor(a: Record<string, string>, th: Theme, valKey = 'w:val'): string | undefined {
  const tc = a['w:themeColor'];
  if (tc) {
    const base = th.colors[THEME_ALIAS[tc] ?? tc];
    if (base) {
      let [r, g, b] = hex2rgb(base);
      if (a['w:themeTint']) {
        const t = parseInt(a['w:themeTint'], 16) / 255;
        r = 255 - (255 - r) * t; g = 255 - (255 - g) * t; b = 255 - (255 - b) * t;
      }
      if (a['w:themeShade']) {
        const s = parseInt(a['w:themeShade'], 16) / 255;
        r *= s; g *= s; b *= s;
      }
      return rgb2hex(r, g, b);
    }
  }
  const v = a[valKey];
  return v ? v.toUpperCase() : undefined;
}

export function themeFont(name: string | undefined, th: Theme): string | undefined {
  if (!name) return undefined;
  if (name.startsWith('major')) return th.major;
  if (name.startsWith('minor')) return th.minor;
  return undefined;
}
export type { XNode };
