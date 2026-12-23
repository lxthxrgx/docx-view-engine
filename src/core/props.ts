import { XNode, kids, first, val, onOff } from './xml';
import { Theme, resolveColor, themeFont } from './theme';
import { Border, Borders, CellMar, ParaProps, RunProps, TabStop } from './types';
import { twipToPx, ptToPx } from './units';

export function merge<T extends object>(...parts: (T | undefined)[]): T {
  const out: any = {};
  for (const p of parts) {
    if (!p) continue;
    for (const k of Object.keys(p)) {
      const v = (p as any)[k];
      if (v !== undefined) out[k] = v;
    }
  }
  return out as T;
}

const HIGHLIGHT: Record<string, string> = {
  yellow: '#FFFF00', green: '#00FF00', cyan: '#00FFFF', magenta: '#FF00FF', blue: '#0000FF', red: '#FF0000',
  darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000',
  darkYellow: '#808000', darkGray: '#808080', lightGray: '#C0C0C0', black: '#000000', white: '#FFFFFF',
};

export function readShd(n: XNode | undefined, th: Theme): string | undefined {
  if (!n) return undefined;
  const fill = resolveColor(n.a, th, 'w:fill');
  if (!fill || fill === 'AUTO') {
    const v = n.a['w:val'];
    if (v && v.startsWith('pct')) {
      const pct = parseInt(v.slice(3), 10);
      if (!Number.isNaN(pct)) { const g = Math.round(255 * (1 - pct / 100)); return `${g.toString(16).padStart(2, '0').repeat(3)}`.toUpperCase(); }
    }
    return undefined;
  }
  return fill;
}

export function readRPr(n: XNode | undefined, th: Theme): RunProps {
  const r: RunProps = {};
  if (!n) return r;
  for (const c of kids(n)) {
    switch (c.n) {
      case 'w:rFonts': {
        const a = c.a;
        r.fAscii = a['w:ascii'] ?? themeFont(a['w:asciiTheme'], th) ?? r.fAscii;
        r.fHAnsi = a['w:hAnsi'] ?? themeFont(a['w:hAnsiTheme'], th) ?? r.fHAnsi;
        r.fEa = a['w:eastAsia'] ?? themeFont(a['w:eastAsiaTheme'], th) ?? r.fEa;
        r.fCs = a['w:cs'] ?? themeFont(a['w:cstheme'], th) ?? r.fCs;
        break;
      }
      case 'w:b': r.bold = onOff(c); break;
      case 'w:i': r.italic = onOff(c); break;
      case 'w:strike': r.strike = onOff(c); break;
      case 'w:dstrike': r.dstrike = onOff(c); break;
      case 'w:caps': r.caps = onOff(c); break;
      case 'w:smallCaps': r.smallCaps = onOff(c); break;
      case 'w:vanish': r.vanish = onOff(c); break;
      case 'w:u': r.underline = val(c) ?? 'single'; break;
      case 'w:color': r.color = resolveColor(c.a, th); break;
      case 'w:sz': { const v = Number(val(c)); if (!Number.isNaN(v)) r.size = v / 2; break; }
      case 'w:highlight': { const v = val(c); if (v) r.highlight = v === 'none' ? undefined : HIGHLIGHT[v]; break; }
      case 'w:shd': r.shd = readShd(c, th); break;
      case 'w:vertAlign': r.vertAlign = val(c) as RunProps['vertAlign']; break;
      case 'w:spacing': { const v = Number(val(c)); if (!Number.isNaN(v)) r.spacing = v / 20; break; }
      case 'w:position': { const v = Number(val(c)); if (!Number.isNaN(v)) r.position = v / 2; break; }
    }
  }
  return r;
}

const BORDER_STYLE: Record<string, string> = {
  single: 'solid', thick: 'solid', double: 'double', dotted: 'dotted', dashed: 'dashed',
  dashSmallGap: 'dashed', dotDash: 'dashed', dotDotDash: 'dashed', dashDotStroked: 'dashed',
  wave: 'solid', doubleWave: 'double', triple: 'double', inset: 'inset', outset: 'outset',
  threeDEmboss: 'ridge', threeDEngrave: 'groove',
};

export function readBorder(n: XNode | undefined, th: Theme): Border | null | undefined {
  if (!n) return undefined;
  const v = n.a['w:val'];
  if (!v || v === 'nil' || v === 'none') return null;
  const sz = Number(n.a['w:sz'] ?? 4);
  const style = BORDER_STYLE[v] ?? 'solid';
  let width = Math.max(1, sz / 6);
  if (v === 'thick') width = Math.max(width, 2.5);
  if (style === 'double') width = Math.max(width, 3);
  const c = resolveColor(n.a, th, 'w:color');
  const color = !c || c === 'AUTO' ? '#000000' : `#${c}`;
  const space = n.a['w:space'] ? ptToPx(Number(n.a['w:space'])) : undefined;
  return { style, width, color, space };
}

export function readBorders(n: XNode | undefined, th: Theme): Borders {
  const b: Borders = {};
  if (!n) return b;
  for (const c of kids(n)) {
    const k =
      c.n === 'w:top' ? 'top' : c.n === 'w:left' || c.n === 'w:start' ? 'left' :
      c.n === 'w:bottom' ? 'bottom' : c.n === 'w:right' || c.n === 'w:end' ? 'right' :
      c.n === 'w:insideH' ? 'insideH' : c.n === 'w:insideV' ? 'insideV' : undefined;
    if (k) b[k] = readBorder(c, th);
  }
  return b;
}

export function mergeBorders(...parts: (Borders | undefined)[]): Borders {
  return merge<Borders>(...parts);
}

export function readCellMar(n: XNode | undefined): CellMar {
  const m: CellMar = {};
  if (!n) return m;
  for (const c of kids(n)) {
    const v = Number(c.a['w:w']);
    if (Number.isNaN(v)) continue;
    const px = twipToPx(v);
    if (c.n === 'w:top') m.top = px;
    else if (c.n === 'w:left' || c.n === 'w:start') m.left = px;
    else if (c.n === 'w:bottom') m.bottom = px;
    else if (c.n === 'w:right' || c.n === 'w:end') m.right = px;
  }
  return m;
}

export function readPPr(n: XNode | undefined, th: Theme): ParaProps {
  const p: ParaProps = {};
  if (!n) return p;
  for (const c of kids(n)) {
    switch (c.n) {
      case 'w:jc': {
        const v = val(c);
        p.jc = v === 'center' ? 'center' : v === 'right' || v === 'end' ? 'right' :
          v === 'both' || v === 'distribute' || v === 'thaiDistribute' ? 'both' : 'left';
        break;
      }
      case 'w:ind': {
        const a = c.a;
        const l = a['w:left'] ?? a['w:start'];
        const r = a['w:right'] ?? a['w:end'];
        if (l !== undefined) p.indLeft = twipToPx(Number(l));
        if (r !== undefined) p.indRight = twipToPx(Number(r));
        if (a['w:hanging'] !== undefined) p.indFirst = -twipToPx(Number(a['w:hanging']));
        else if (a['w:firstLine'] !== undefined) p.indFirst = twipToPx(Number(a['w:firstLine']));
        break;
      }
      case 'w:spacing': {
        const a = c.a;
        if (a['w:before'] !== undefined) { p.spBefore = twipToPx(Number(a['w:before'])); p.beforeAuto = false; }
        if (a['w:after'] !== undefined) { p.spAfter = twipToPx(Number(a['w:after'])); p.afterAuto = false; }
        if (a['w:beforeAutospacing'] !== undefined) p.beforeAuto = a['w:beforeAutospacing'] === '1' || a['w:beforeAutospacing'] === 'true';
        if (a['w:afterAutospacing'] !== undefined) p.afterAuto = a['w:afterAutospacing'] === '1' || a['w:afterAutospacing'] === 'true';
        if (a['w:line'] !== undefined) {
          const rule = (a['w:lineRule'] as ParaProps['lineRule']) ?? 'auto';
          const v = Number(a['w:line']);
          p.lineRule = rule;
          p.line = rule === 'auto' ? v / 240 : twipToPx(v);
        }
        break;
      }
      case 'w:contextualSpacing': p.contextual = onOff(c); break;
      case 'w:keepNext': p.keepNext = onOff(c); break;
      case 'w:keepLines': p.keepLines = onOff(c); break;
      case 'w:pageBreakBefore': p.pageBreakBefore = onOff(c); break;
      case 'w:widowControl': p.widowControl = onOff(c); break;
      case 'w:bidi': p.bidi = onOff(c); break;
      case 'w:outlineLvl': p.outline = Number(val(c)); break;
      case 'w:shd': p.shd = readShd(c, th); break;
      case 'w:pBdr': {
        const b: NonNullable<ParaProps['bdr']> = {};
        for (const e of kids(c)) {
          const k = e.n === 'w:top' ? 'top' : e.n === 'w:bottom' ? 'bottom' : e.n === 'w:between' ? 'between' :
            e.n === 'w:left' || e.n === 'w:start' ? 'left' : e.n === 'w:right' || e.n === 'w:end' ? 'right' : undefined;
          if (k) b[k] = readBorder(e, th);
        }
        p.bdr = b;
        break;
      }
      case 'w:tabs': {
        const tabs: TabStop[] = [];
        for (const t of kids(c, 'w:tab')) {
          tabs.push({ pos: twipToPx(Number(t.a['w:pos'] ?? 0)), val: t.a['w:val'] ?? 'left', leader: t.a['w:leader'] });
        }
        p.tabs = tabs;
        break;
      }
      case 'w:numPr': {
        const id = val(first(c, 'w:numId'));
        const lv = val(first(c, 'w:ilvl'));
        if (id !== undefined) p.numId = id;
        if (lv !== undefined) p.ilvl = Number(lv);
        break;
      }
    }
  }
  return p;
}
