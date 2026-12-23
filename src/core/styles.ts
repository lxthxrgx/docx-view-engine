import { XNode, parseXml, kids, first, val } from './xml';
import { Theme } from './theme';
import { Borders, CellMar, ParaProps, RunProps } from './types';
import { merge, mergeBorders, readBorders, readCellMar, readPPr, readRPr, readShd } from './props';

export interface TcProps {
  shd?: string;
  borders?: Borders;
  mar?: CellMar;
  vAlign?: 'top' | 'center' | 'bottom';
}
export interface TblLayer {
  p: ParaProps;
  r: RunProps;
  tc: TcProps;
}
export interface TableStyle {
  borders: Borders;
  mar: CellMar;
  rowBand: number;
  colBand: number;
  base: TblLayer;
  cond: Record<string, TblLayer>;
}
interface StyleDef {
  id: string;
  type: string;
  name?: string;
  basedOn?: string;
  isDefault: boolean;
  p: ParaProps;
  r: RunProps;
  tbl?: {
    borders: Borders; mar: CellMar; rowBand?: number; colBand?: number;
    base: TblLayer; cond: Record<string, TblLayer>;
  };
}

export function readTcPr(n: XNode | undefined, th: Theme): TcProps {
  const t: TcProps = {};
  if (!n) return t;
  const shd = first(n, 'w:shd');
  if (shd) t.shd = readShd(shd, th);
  const b = first(n, 'w:tcBorders');
  if (b) t.borders = readBorders(b, th);
  const m = first(n, 'w:tcMar');
  if (m) t.mar = readCellMar(m);
  const va = val(first(n, 'w:vAlign'));
  if (va) t.vAlign = va === 'center' ? 'center' : va === 'bottom' ? 'bottom' : 'top';
  return t;
}

export function mergeTc(...parts: (TcProps | undefined)[]): TcProps {
  const out: TcProps = {};
  for (const p of parts) {
    if (!p) continue;
    if (p.shd !== undefined) out.shd = p.shd;
    if (p.vAlign) out.vAlign = p.vAlign;
    if (p.borders) out.borders = mergeBorders(out.borders, p.borders);
    if (p.mar) out.mar = merge(out.mar, p.mar);
  }
  return out;
}
function mergeLayer(a: TblLayer, b: TblLayer | undefined): TblLayer {
  if (!b) return a;
  return { p: merge(a.p, b.p), r: merge(a.r, b.r), tc: mergeTc(a.tc, b.tc) };
}
const emptyLayer = (): TblLayer => ({ p: {}, r: {}, tc: {} });

function readLayer(s: XNode, th: Theme): TblLayer {
  return { p: readPPr(first(s, 'w:pPr'), th), r: readRPr(first(s, 'w:rPr'), th), tc: readTcPr(first(s, 'w:tcPr'), th) };
}

export class Styles {
  private map = new Map<string, StyleDef>();
  defP: ParaProps = {};
  defR: RunProps = {};
  defaultPara?: string;
  defaultTable?: string;

  constructor(xml: string | undefined, private th: Theme) {
    if (!xml) return;
    const root = parseXml(xml);
    const dd = first(root, 'w:docDefaults');
    this.defR = readRPr(first(first(dd, 'w:rPrDefault'), 'w:rPr'), th);
    this.defP = readPPr(first(first(dd, 'w:pPrDefault'), 'w:pPr'), th);

    for (const s of kids(root, 'w:style')) {
      const id = s.a['w:styleId'];
      if (!id) continue;
      const type = s.a['w:type'] ?? 'paragraph';
      const def: StyleDef = {
        id, type,
        name: val(first(s, 'w:name')),
        basedOn: val(first(s, 'w:basedOn')),
        isDefault: s.a['w:default'] === '1',
        p: readPPr(first(s, 'w:pPr'), th),
        r: readRPr(first(s, 'w:rPr'), th),
      };
      if (type === 'table') {
        const tblPr = first(s, 'w:tblPr');
        const cond: Record<string, TblLayer> = {};
        for (const sp of kids(s, 'w:tblStylePr')) {
          const t = sp.a['w:type'];
          if (t) cond[t] = readLayer(sp, th);
        }
        const rb = Number(val(first(tblPr, 'w:tblStyleRowBandSize')));
        const cb = Number(val(first(tblPr, 'w:tblStyleColBandSize')));
        def.tbl = {
          borders: readBorders(first(tblPr, 'w:tblBorders'), th),
          mar: readCellMar(first(tblPr, 'w:tblCellMar')),
          rowBand: Number.isFinite(rb) && rb > 0 ? rb : undefined,
          colBand: Number.isFinite(cb) && cb > 0 ? cb : undefined,
          base: { p: def.p, r: def.r, tc: readTcPr(first(s, 'w:tcPr'), th) },
          cond,
        };
        if (def.isDefault) this.defaultTable = id;
      }
      if (type === 'paragraph' && def.isDefault) this.defaultPara = id;
      this.map.set(id, def);
    }
  }

  private chain(id: string | undefined): StyleDef[] {
    const out: StyleDef[] = [];
    const seen = new Set<string>();
    while (id && !seen.has(id)) {
      seen.add(id);
      const s = this.map.get(id);
      if (!s) break;
      out.unshift(s);
      id = s.basedOn;
    }
    return out;
  }

  para(id: string | undefined): { p: ParaProps; r: RunProps } {
    const ch = this.chain(id);
    return { p: merge(...ch.map((s) => s.p)), r: merge(...ch.map((s) => s.r)) };
  }
  
  char(id: string | undefined): RunProps {
    return merge(...this.chain(id).map((s) => s.r));
  }

  table(id: string | undefined): TableStyle | undefined {
    const ch = this.chain(id).filter((s) => s.tbl);
    if (!ch.length) return undefined;
    let borders: Borders = {};
    let mar: CellMar = {};
    let rowBand = 1;
    let colBand = 1;
    let base = emptyLayer();
    const cond: Record<string, TblLayer> = {};
    for (const s of ch) {
      const t = s.tbl!;
      borders = mergeBorders(borders, t.borders);
      mar = merge(mar, t.mar);
      if (t.rowBand) rowBand = t.rowBand;
      if (t.colBand) colBand = t.colBand;
      base = mergeLayer(base, t.base);
      for (const k of Object.keys(t.cond)) cond[k] = mergeLayer(cond[k] ?? emptyLayer(), t.cond[k]);
    }
    return { borders, mar, rowBand, colBand, base, cond };
  }
}
