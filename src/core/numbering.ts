import { parseXml, kids, first, val } from './xml';
import { Theme } from './theme';
import { ParaProps, RunProps } from './types';
import { readPPr, readRPr } from './props';

export interface LvlDef {
  start: number;
  fmt: string;
  text: string;
  suff: 'tab' | 'space' | 'nothing';
  isLgl: boolean;
  restart?: number;
  p: ParaProps;
  r: RunProps;
}
interface NumDef {
  abstractId: string;
  overrides: Map<number, { start?: number; lvl?: LvlDef }>;
}

const RU = 'абвгдежзиклмнопрстуфхцчшщэюя'.split('');

function alpha(n: number, upper: boolean): string {
  const base = upper ? 65 : 97;
  const letter = String.fromCharCode(base + ((n - 1) % 26));
  return letter.repeat(Math.floor((n - 1) / 26) + 1);
}
function roman(n: number): string {
  const t: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = '';
  for (const [v, r] of t) while (n >= v) { s += r; n -= v; }
  return s;
}
export function formatNumber(n: number, fmt: string): string {
  switch (fmt) {
    case 'decimal': return String(n);
    case 'decimalZero': return n < 10 ? `0${n}` : String(n);
    case 'lowerLetter': return alpha(n, false);
    case 'upperLetter': return alpha(n, true);
    case 'lowerRoman': return roman(n).toLowerCase();
    case 'upperRoman': return roman(n);
    case 'ordinal': return `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
    case 'russianLower': return RU[(n - 1) % RU.length].repeat(Math.floor((n - 1) / RU.length) + 1);
    case 'russianUpper': return RU[(n - 1) % RU.length].toUpperCase().repeat(Math.floor((n - 1) / RU.length) + 1);
    case 'decimalEnclosedCircle': return n >= 1 && n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : String(n);
    case 'none': return '';
    default: return String(n);
  }
}

export function bulletGlyph(text: string, font?: string): string {
  if (!text) return '•';
  const ch = text.codePointAt(0)!;
  const f = (font ?? '').toLowerCase();
  const low = ch >= 0xf000 ? ch - 0xf000 : ch;
  if (ch >= 0xf000 || f.includes('symbol') || f.includes('wingdings')) {
    if (f.includes('wingdings')) {
      const w: Record<number, string> = { 0xa7: '▪', 0x6e: '■', 0x6f: '□', 0x71: '❑', 0x76: '❖', 0xd8: '➢', 0xfc: '✓', 0xfb: '✗', 0xa8: '◻', 0x9f: '•', 0xb7: '•', 0x6c: '●', 0x75: '◆' };
      return w[low] ?? '•';
    }
    const s: Record<number, string> = { 0xb7: '•', 0xa7: '▪', 0xd8: '⇒', 0xa8: '♦', 0x6f: 'o' };
    return s[low] ?? '•';
  }
  return text;
}

export class Numbering {
  private abstracts = new Map<string, Map<number, LvlDef>>();
  private nums = new Map<string, NumDef>();
  private counters = new Map<string, (number | undefined)[]>();
  private seen = new Set<string>();

  constructor(xml: string | undefined, th: Theme) {
    if (!xml) return;
    const root = parseXml(xml);
    const readLvl = (l: ReturnType<typeof first>): LvlDef => ({
      start: Number(val(first(l, 'w:start')) ?? 1),
      fmt: val(first(l, 'w:numFmt')) ?? 'decimal',
      text: val(first(l, 'w:lvlText')) ?? '',
      suff: (val(first(l, 'w:suff')) as LvlDef['suff']) ?? 'tab',
      isLgl: !!first(l, 'w:isLgl'),
      restart: first(l, 'w:lvlRestart') ? Number(val(first(l, 'w:lvlRestart'))) : undefined,
      p: readPPr(first(l, 'w:pPr'), th),
      r: readRPr(first(l, 'w:rPr'), th),
    });
    for (const a of kids(root, 'w:abstractNum')) {
      const m = new Map<number, LvlDef>();
      for (const l of kids(a, 'w:lvl')) m.set(Number(l.a['w:ilvl']), readLvl(l));
      this.abstracts.set(a.a['w:abstractNumId'], m);
    }
    for (const n of kids(root, 'w:num')) {
      const ov = new Map<number, { start?: number; lvl?: LvlDef }>();
      for (const o of kids(n, 'w:lvlOverride')) {
        const st = first(o, 'w:startOverride');
        const lv = first(o, 'w:lvl');
        ov.set(Number(o.a['w:ilvl']), { start: st ? Number(val(st)) : undefined, lvl: lv ? readLvl(lv) : undefined });
      }
      this.nums.set(n.a['w:numId'], { abstractId: val(first(n, 'w:abstractNumId')) ?? '', overrides: ov });
    }
  }

  level(numId: string, ilvl: number): LvlDef | undefined {
    const n = this.nums.get(numId);
    if (!n) return undefined;
    return n.overrides.get(ilvl)?.lvl ?? this.abstracts.get(n.abstractId)?.get(ilvl);
  }

  next(numId: string, ilvl: number): { marker: string; lvl: LvlDef } | undefined {
    const n = this.nums.get(numId);
    const lvl = this.level(numId, ilvl);
    if (!n || !lvl) return undefined;
    let cs = this.counters.get(n.abstractId);
    if (!cs) { cs = new Array(9).fill(undefined); this.counters.set(n.abstractId, cs); }

    if (!this.seen.has(numId)) {
      this.seen.add(numId);
      for (const [l, o] of n.overrides) {
        if (o.start !== undefined) { cs[l] = undefined; for (let k = l + 1; k < 9; k++) cs[k] = undefined; (cs as any)[`s${l}`] = o.start; }
      }
    }
    const startOf = (l: number): number => {
      const ov = n.overrides.get(l)?.start;
      return ov ?? this.level(numId, l)?.start ?? 1;
    };
    cs[ilvl] = cs[ilvl] === undefined ? ((cs as any)[`s${ilvl}`] ?? startOf(ilvl)) : cs[ilvl]! + 1;
    for (let k = ilvl + 1; k < 9; k++) {
      if (this.level(numId, k)?.restart === 0) continue;
      cs[k] = undefined;
    }

    if (lvl.fmt === 'bullet') {
      return { marker: bulletGlyph(lvl.text, lvl.r.fAscii ?? lvl.r.fHAnsi), lvl };
    }
    const marker = lvl.text.replace(/%(\d)/g, (_, d: string) => {
      const l = Number(d) - 1;
      const v = cs![l] ?? startOf(l);
      const f = lvl.isLgl ? 'decimal' : (this.level(numId, l)?.fmt ?? 'decimal');
      return formatNumber(v, f);
    });
    return { marker, lvl };
  }
}
