import { XMLParser } from 'fast-xml-parser';

export interface XNode {
  n: string;
  a: Record<string, string>;
  c: XNode[];
  t?: string;
}

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
});

function decodeNum(s: string): string {
  if (s.indexOf('&#') < 0) return s;
  return s.replace(/&#(x[0-9a-fA-F]+|\d+);/g, (_, g: string) => {
    const code = g[0] === 'x' ? parseInt(g.slice(1), 16) : parseInt(g, 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

function conv(arr: any[]): XNode[] {
  const out: XNode[] = [];
  for (const item of arr) {
    const raw = item[':@'];
    for (const key of Object.keys(item)) {
      if (key === ':@') continue;
      if (key === '#text') {
        out.push({ n: '#text', a: {}, c: [], t: decodeNum(String(item[key])) });
        continue;
      }
      if (key.startsWith('?')) continue;
      const a: Record<string, string> = {};
      if (raw) for (const k of Object.keys(raw)) a[k.startsWith('@_') ? k.slice(2) : k] = decodeNum(String(raw[k]));
      out.push({ n: key, a, c: conv(item[key] as any[]) });
    }
  }
  return out;
}

export function parseXml(xml: string): XNode | undefined {
  const arr = parser.parse(xml) as any[];
  return conv(arr).find((n) => n.n !== '#text');
}

export function kids(n: XNode | undefined, name?: string): XNode[] {
  if (!n) return [];
  return n.c.filter((x) => x.n !== '#text' && (name === undefined || x.n === name));
}
export function first(n: XNode | undefined, name: string): XNode | undefined {
  return n?.c.find((x) => x.n === name);
}
export function val(n: XNode | undefined): string | undefined {
  return n?.a['w:val'];
}

export function onOff(n: XNode | undefined): boolean | undefined {
  if (!n) return undefined;
  const v = n.a['w:val'];
  return !(v === '0' || v === 'false' || v === 'off');
}
export function textOf(n: XNode | undefined): string {
  if (!n) return '';
  if (n.n === '#text') return n.t ?? '';
  return n.c.map(textOf).join('');
}

export function deep(n: XNode | undefined, name: string): XNode | undefined {
  if (!n) return undefined;
  for (const c of n.c) {
    if (c.n === name) return c;
    const r = deep(c, name);
    if (r) return r;
  }
  return undefined;
}
