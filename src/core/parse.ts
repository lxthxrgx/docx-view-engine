import { XNode, parseXml, kids, first, val, textOf, deep } from './xml';
import { unzip, readText, toBase64 } from './zip';
import { Theme, parseTheme } from './theme';
import { Styles, TblLayer, TableStyle, TcProps, mergeTc, readTcPr } from './styles';
import { Numbering, LvlDef } from './numbering';
import { merge, mergeBorders, readBorders, readCellMar, readPPr, readRPr, readShd } from './props';
import { twipToPx, emuToPx } from './units';
import {
  Block, Borders, Cell, CellMar, DocModel, HeaderFooterSet, ImageAnchor, Inline, ListInfo, Paragraph,
  ParaProps, Row, RunProps, Section, SectionProps, SdtBlock, SdtInfo, SdtType, TableBlock,
} from './types';

interface Rel { type: string; target: string; external: boolean }
interface FieldState {
  instr: string;
  phase: 'instr' | 'result';
  suppress?: boolean;
  collect?: Inline[];
  href?: string;
  outRef: Inline[];
}
interface Shared {
  sdtN: number;
  fnN: number;
  fields: SdtInfo[];
  warnings: string[];
  fieldStack: FieldState[];
  images: Map<string, string | null>;
  parts: Map<string, Block[]>;
}
interface Ctx {
  files: Map<string, Uint8Array>;
  th: Theme;
  styles: Styles;
  numbering: Numbering;
  rels: Map<string, Rel>;
  partDir: string;
  partPath: string;
  shared: Shared;
  compat: number;
  availW: number;
  tableText?: { p: ParaProps; r: RunProps };
}

function parseRels(xml?: string): Map<string, Rel> {
  const m = new Map<string, Rel>();
  if (!xml) return m;
  for (const r of kids(parseXml(xml), 'Relationship')) {
    m.set(r.a['Id'], { type: r.a['Type'] ?? '', target: r.a['Target'] ?? '', external: r.a['TargetMode'] === 'External' });
  }
  return m;
}

function resolvePath(dir: string, target: string): string {
  const parts = (target.startsWith('/') ? target.slice(1) : dir + target).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

function numberSdts(root: XNode | undefined) {
  let n = 0;
  const walk = (x: XNode) => {
    if (x.n === 'w:sdt') x.a['__i'] = String(n++);
    for (const c of x.c) walk(c);
  };
  if (root) walk(root);
}

const warn = (ctx: Ctx, msg: string) => {
  if (!ctx.shared.warnings.includes(msg)) ctx.shared.warnings.push(msg);
};

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp',
  svg: 'image/svg+xml', webp: 'image/webp', tif: 'image/tiff', tiff: 'image/tiff',
};

function loadImage(ctx: Ctx, target: string): string | undefined {
  const path = resolvePath(ctx.partDir, target);
  const cache = ctx.shared.images;
  if (cache.has(path)) return cache.get(path) ?? undefined;
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const bytes = ctx.files.get(path);
  let src: string | null = null;
  if (bytes && MIME[ext]) src = `data:${MIME[ext]};base64,${toBase64(bytes)}`;
  else warn(ctx, `.${ext} images are not supported by browsers (${path})`);
  cache.set(path, src);
  return src ?? undefined;
}

function parseDrawing(d: XNode, ctx: Ctx, s: RunProps): Inline | undefined {
  const holder = first(d, 'wp:inline') ?? first(d, 'wp:anchor');
  if (!holder) return undefined;
  const ext = first(holder, 'wp:extent');
  const w = emuToPx(Number(ext?.a['cx'] ?? 0));
  const h = emuToPx(Number(ext?.a['cy'] ?? 0));
  const blip = deep(first(holder, 'a:graphic'), 'a:blip');
  if (!blip) {
    warn(ctx, 'Shapes, text boxes and charts are not rendered yet (pictures only)');
    return undefined;
  }
  const rid = blip.a['r:embed'] ?? blip.a['r:link'];
  const rel = rid ? ctx.rels.get(rid) : undefined;
  if (!rel) return undefined;
  const src = loadImage(ctx, rel.target);
  if (!src) return undefined;

  const sr = deep(first(holder, 'a:graphic'), 'a:srcRect');
  let crop: [number, number, number, number] | undefined;
  if (sr) {
    const g = (k: string) => Number(sr.a[k] ?? 0) / 100000;
    const c: [number, number, number, number] = [g('l'), g('t'), g('r'), g('b')];
    if (c.some((x) => x !== 0)) crop = c;
  }
  const xfrm = deep(first(holder, 'a:graphic'), 'a:xfrm');
  const rot = xfrm?.a['rot'] ? Number(xfrm.a['rot']) / 60000 : undefined;

  const img: Extract<Inline, { t: 'image' }> = { t: 'image', src, w, h, alt: first(holder, 'wp:docPr')?.a['descr'], crop, rot, s };
  if (holder.n === 'wp:anchor') {
    const ph = first(holder, 'wp:positionH');
    const pv = first(holder, 'wp:positionV');
    const a = holder.a;
    const num = (x?: string) => emuToPx(Number(x ?? 0));
    const anchor: ImageAnchor = {
      wrap: first(holder, 'wp:wrapTopAndBottom') ? 'topBottom'
        : first(holder, 'wp:wrapSquare') || first(holder, 'wp:wrapTight') || first(holder, 'wp:wrapThrough') ? 'square' : 'none',
      behind: a['behindDoc'] === '1',
      hRel: ph?.a['relativeFrom'] ?? 'column',
      vRel: pv?.a['relativeFrom'] ?? 'paragraph',
      hAlign: textOf(first(ph, 'wp:align')) || undefined,
      vAlign: textOf(first(pv, 'wp:align')) || undefined,
      hOff: num(textOf(first(ph, 'wp:posOffset'))),
      vOff: num(textOf(first(pv, 'wp:posOffset'))),
      distL: num(a['distL']), distR: num(a['distR']), distT: num(a['distT']), distB: num(a['distB']),
    };
    img.anchor = anchor;
  }
  return img;
}

function parsePict(p: XNode, ctx: Ctx, s: RunProps): Inline | undefined {
  const im = deep(p, 'v:imagedata');
  const rid = im?.a['r:id'];
  const rel = rid ? ctx.rels.get(rid) : undefined;
  if (!rel) return undefined;
  const src = loadImage(ctx, rel.target);
  if (!src) return undefined;
  const style = deep(p, 'v:shape')?.a['style'] ?? '';
  const dim = (k: string): number => {
    const m = new RegExp(`${k}:\\s*([\\d.]+)(pt|px|in|cm|mm)?`).exec(style);
    if (!m) return 0;
    const v = Number(m[1]);
    const u = m[2] ?? 'px';
    return u === 'pt' ? (v * 96) / 72 : u === 'in' ? v * 96 : u === 'cm' ? (v * 96) / 2.54 : u === 'mm' ? (v * 96) / 25.4 : v;
  };
  return { t: 'image', src, w: dim('width'), h: dim('height'), s };
}

function readSdtInfo(sdt: XNode, ctx: Ctx, level: SdtInfo['level']): SdtInfo {
  const pr = first(sdt, 'w:sdtPr');
  const has = (n: string) => !!first(pr, n);
  let type: SdtType = 'richText';
  if (has('w:comboBox')) type = 'comboBox';
  else if (has('w:dropDownList')) type = 'dropDown';
  else if (has('w:date')) type = 'date';
  else if (has('w14:checkbox')) type = 'checkbox';
  else if (has('w:picture')) type = 'picture';
  else if (has('w:text')) type = 'text';
  else if (has('w:docPartObj') || has('w:docPartList')) type = 'docPart';
  else if (has('w:group')) type = 'group';
  else if (has('w:citation')) type = 'citation';
  else if (has('w:bibliography')) type = 'bibliography';
  else if (has('w:equation')) type = 'equation';
  else if (has('w15:repeatingSection') || has('w15:repeatingSectionItem')) type = 'repeating';

  const listNode = first(pr, 'w:comboBox') ?? first(pr, 'w:dropDownList');
  const items = kids(listNode, 'w:listItem').map((li) => ({
    display: li.a['w:displayText'] ?? li.a['w:value'] ?? '',
    value: li.a['w:value'] ?? li.a['w:displayText'] ?? '',
  }));
  const cb = first(pr, 'w14:checkbox');
  const chk = first(cb, 'w14:checked')?.a['w14:val'];
  const info: SdtInfo = {
    uid: `sdt${++ctx.shared.sdtN}`,
    part: ctx.partPath,
    idx: Number(sdt.a['__i'] ?? -1),
    id: val(first(pr, 'w:id')),
    type, level,
    alias: val(first(pr, 'w:alias')),
    tag: val(first(pr, 'w:tag')),
    lock: val(first(pr, 'w:lock')),
    placeholder: has('w:showingPlcHdr'),
    multiline: first(pr, 'w:text')?.a['w:multiLine'] === '1' || undefined,
    items: items.length ? items : undefined,
    dateFormat: val(first(first(pr, 'w:date'), 'w:dateFormat')),
    checked: cb ? chk === '1' || chk === 'true' : undefined,
    appearance: first(pr, 'w15:appearance')?.a['w15:val'],
    color: first(pr, 'w15:color')?.a['w:val'],
    bound: has('w:dataBinding') || undefined,
    text: '',
  };
  ctx.shared.fields.push(info);
  return info;
}

function inlinesText(list: Inline[]): string {
  let s = '';
  for (const i of list) {
    if (i.t === 'text') s += i.text;
    else if (i.t === 'tab') s += '\t';
    else if (i.t === 'link' || i.t === 'sdt') s += inlinesText(i.children);
  }
  return s;
}
function blocksText(bs: Block[]): string {
  const parts: string[] = [];
  for (const b of bs) {
    if (b.t === 'p') parts.push(inlinesText(b.inlines));
    else if (b.t === 'sdt') parts.push(blocksText(b.blocks));
    else for (const r of b.rows) for (const c of r.cells) parts.push(blocksText(c.blocks));
  }
  return parts.join('\n');
}

function fieldKind(instr: string): string {
  return (instr.trim().split(/\s+/)[0] ?? '').toUpperCase();
}
function hrefFromInstr(instr: string, ctx: Ctx): string | undefined {
  const m = /HYPERLINK\s+(?:\\l\s+)?"([^"]+)"/i.exec(instr);
  if (!m) return undefined;
  return /\\l\s/i.test(instr) ? `#${m[1]}` : m[1];
}
function isHidden(ctx: Ctx): boolean {
  return ctx.shared.fieldStack.some((f) => f.phase === 'instr' || f.suppress);
}
function emit(ctx: Ctx, out: Inline[], i: Inline) {
  const st = ctx.shared.fieldStack;
  for (let k = st.length - 1; k >= 0; k--) {
    if (st[k].collect && st[k].outRef === out) { st[k].collect!.push(i); return; }
  }
  out.push(i);
}

const SYMBOL_MAP: Record<number, string> = { 0xfc: '✓', 0xfb: '✗', 0xa8: '☐', 0xfe: '☑', 0x6f: '☐', 0x78: '☒' };

function processRunChildren(nodes: XNode[], ctx: Ctx, s: RunProps, out: Inline[]) {
  const st = ctx.shared.fieldStack;
  for (let idx = 0; idx < nodes.length; idx++) {
    const c = nodes[idx];
    switch (c.n) {
      case 'w:fldChar': {
        const t = c.a['w:fldCharType'];
        if (t === 'begin') st.push({ instr: '', phase: 'instr', outRef: out });
        else if (t === 'separate' && st.length) {
          const f = st[st.length - 1];
          f.phase = 'result';
          const k = fieldKind(f.instr);
          if (k === 'PAGE' || k === 'NUMPAGES') { out.push({ t: 'field', kind: k, s }); f.suppress = true; }
          else if (k === 'HYPERLINK') { f.href = hrefFromInstr(f.instr, ctx); if (f.href) f.collect = []; }
        } else if (t === 'end' && st.length) {
          const f = st.pop()!;
          if (f.collect && f.href) emit(ctx, f.outRef, { t: 'link', href: f.href, children: f.collect });
        }
        break;
      }
      case 'w:instrText': {
        const f = st[st.length - 1];
        if (f && f.phase === 'instr') f.instr += textOf(c);
        break;
      }
      default: {
        if (isHidden(ctx)) break;
        switch (c.n) {
          case 'w:t': { const text = textOf(c); if (text) emit(ctx, out, { t: 'text', text, s }); break; }
          case 'w:tab': case 'w:ptab': emit(ctx, out, { t: 'tab', s }); break;
          case 'w:br': {
            const type = c.a['w:type'];
            const rest = nodes.slice(idx + 1).some((x) => x.n === 'w:t' || x.n === 'w:drawing' || x.n === 'w:tab');
            emit(ctx, out, { t: 'br', s, page: type === 'page' || type === 'column' || undefined, last: !rest || undefined });
            break;
          }
          case 'w:cr': emit(ctx, out, { t: 'br', s }); break;
          case 'w:noBreakHyphen': emit(ctx, out, { t: 'text', text: '\u2011', s }); break;
          case 'w:softHyphen': emit(ctx, out, { t: 'text', text: '\u00AD', s }); break;
          case 'w:sym': {
            const code = parseInt(c.a['w:char'] ?? '0', 16);
            const low = code >= 0xf000 ? code - 0xf000 : code;
            const f = (c.a['w:font'] ?? '').toLowerCase();
            const text = f.includes('wingdings') || f.includes('symbol') ? (SYMBOL_MAP[low] ?? '•') : String.fromCodePoint(code);
            emit(ctx, out, { t: 'text', text, s });
            break;
          }
          case 'w:drawing': { const im = parseDrawing(c, ctx, s); if (im) emit(ctx, out, im); break; }
          case 'w:pict': { const im = parsePict(c, ctx, s); if (im) emit(ctx, out, im); break; }
          case 'w:footnoteReference': case 'w:endnoteReference':
            emit(ctx, out, { t: 'text', text: String(++ctx.shared.fnN), s: { ...s, vertAlign: 'superscript' } });
            break;
          case 'mc:AlternateContent': {
            const before = out.length;
            const ch = first(c, 'mc:Choice');
            if (ch) processRunChildren(ch.c, ctx, s, out);
            const fb = first(c, 'mc:Fallback');
            if (out.length === before && fb) processRunChildren(fb.c, ctx, s, out);
            break;
          }
        }
      }
    }
  }
}

function parseRun(r: XNode, ctx: Ctx, base: RunProps, out: Inline[]) {
  const rPr = first(r, 'w:rPr');
  const s = merge<RunProps>(base, ctx.styles.char(val(first(rPr, 'w:rStyle'))), readRPr(rPr, ctx.th));
  if (s.vanish) {
    processRunChildren(r.c.filter((x) => x.n === 'w:fldChar' || x.n === 'w:instrText'), ctx, s, out);
    return;
  }
  processRunChildren(r.c.filter((x) => x.n !== 'w:rPr'), ctx, s, out);
}

function parseInlines(nodes: XNode[], ctx: Ctx, base: RunProps, out: Inline[]) {
  for (const n of nodes) {
    switch (n.n) {
      case 'w:r': parseRun(n, ctx, base, out); break;
      case 'w:hyperlink': {
        if (isHidden(ctx)) break;
        const ch: Inline[] = [];
        parseInlines(n.c, ctx, base, ch);
        const rel = n.a['r:id'] ? ctx.rels.get(n.a['r:id']) : undefined;
        const href = rel ? rel.target : n.a['w:anchor'] ? `#${n.a['w:anchor']}` : '';
        if (ch.length) emit(ctx, out, { t: 'link', href, children: ch });
        break;
      }
      case 'w:sdt': {
        const info = readSdtInfo(n, ctx, 'inline');
        const content = first(n, 'w:sdtContent');
        const ch: Inline[] = [];
        parseInlines(content?.c ?? [], ctx, base, ch);
        info.text = inlinesText(ch);
        if (info.type === 'checkbox' && info.text === '') info.text = info.checked ? '☒' : '☐';
        emit(ctx, out, { t: 'sdt', info, children: ch });
        break;
      }
      case 'w:fldSimple': {
        const k = fieldKind(n.a['w:instr'] ?? '');
        const rPr = first(first(n, 'w:r'), 'w:rPr');
        if (k === 'PAGE' || k === 'NUMPAGES') {
          emit(ctx, out, { t: 'field', kind: k, s: merge<RunProps>(base, ctx.styles.char(val(first(rPr, 'w:rStyle'))), readRPr(rPr, ctx.th)) });
        } else if (k === 'HYPERLINK') {
          const href = hrefFromInstr(n.a['w:instr'] ?? '', ctx);
          const ch: Inline[] = [];
          parseInlines(n.c, ctx, base, ch);
          if (href) emit(ctx, out, { t: 'link', href, children: ch });
          else for (const i of ch) emit(ctx, out, i);
        } else parseInlines(n.c, ctx, base, out);
        break;
      }
      case 'w:ins': case 'w:moveTo': case 'w:smartTag': case 'w:customXml': case 'w:bdo': case 'w:dir':
        parseInlines(n.c, ctx, base, out);
        break;
      case 'mc:AlternateContent': {
        const ch = first(n, 'mc:Choice');
        if (ch) parseInlines(ch.c, ctx, base, out);
        break;
      }
    }
  }
}

function parseParagraph(p: XNode, ctx: Ctx): Paragraph {
  const th = ctx.th;
  const pPr = first(p, 'w:pPr');
  const styleId = val(first(pPr, 'w:pStyle')) ?? ctx.styles.defaultPara;
  const st = ctx.styles.para(styleId);
  const direct = readPPr(pPr, th);
  const tt = ctx.tableText;

  const numId = direct.numId ?? st.p.numId;
  const ilvl = direct.ilvl ?? st.p.ilvl ?? 0;
  const hasNum = numId !== undefined && numId !== '0';
  const lvl: LvlDef | undefined = hasNum ? ctx.numbering.level(numId!, ilvl) : undefined;

  const props: ParaProps =
    direct.numId !== undefined
      ? merge<ParaProps>(ctx.styles.defP, tt?.p, st.p, lvl?.p, direct)
      : merge<ParaProps>(ctx.styles.defP, tt?.p, lvl?.p, st.p, direct);

  const baseRun = merge<RunProps>(ctx.styles.defR, tt?.r, st.r);
  const mark = merge<RunProps>(baseRun, readRPr(first(pPr, 'w:rPr'), th));

  let list: ListInfo | undefined;
  if (hasNum && lvl) {
    const nx = ctx.numbering.next(numId!, ilvl);
    if (nx) {
      const ms = merge<RunProps>(mark, nx.lvl.r);
      if (nx.lvl.fmt === 'bullet') {
        const f = (ms.fAscii ?? ms.fHAnsi ?? '').toLowerCase();
        if (f.includes('symbol') || f.includes('wingdings')) { ms.fAscii = undefined; ms.fHAnsi = undefined; ms.fEa = undefined; ms.fCs = undefined; }
      }
      list = { marker: nx.marker, markerStyle: ms, suff: nx.lvl.suff, hanging: props.indFirst && props.indFirst < 0 ? -props.indFirst : 0 };
    }
  }

  const inlines: Inline[] = [];
  parseInlines(p.c, ctx, baseRun, inlines);

  const para: Paragraph = { t: 'p', styleId, props, mark, inlines, list };
  const sp = first(pPr, 'w:sectPr');
  if (sp) para.sect = parseSectPr(sp, ctx);
  return para;
}

function groupBorders(blocks: Block[]) {
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.t !== 'p' || !b.props.bdr) continue;
    const key = JSON.stringify([b.props.bdr, b.props.indLeft, b.props.indRight]);
    const prev = blocks[i - 1];
    const next = blocks[i + 1];
    const same = (o?: Block) => o && o.t === 'p' && o.props.bdr && JSON.stringify([o.props.bdr, o.props.indLeft, o.props.indRight]) === key;
    const bdr = { ...b.props.bdr };
    if (same(prev)) bdr.top = b.props.bdr.between ?? null;
    if (same(next)) bdr.bottom = null;
    b.props = { ...b.props, bdr };
  }
}

function parseBody(nodes: XNode[], ctx: Ctx): Block[] {
  const out: Block[] = [];
  for (const n of nodes) {
    switch (n.n) {
      case 'w:p': out.push(parseParagraph(n, ctx)); break;
      case 'w:tbl': out.push(parseTable(n, ctx)); break;
      case 'w:sdt': {
        const info = readSdtInfo(n, ctx, 'block');
        const blocks = parseBody(first(n, 'w:sdtContent')?.c ?? [], ctx);
        info.text = blocksText(blocks);
        if (info.type === 'checkbox' && info.text === '') info.text = info.checked ? '☒' : '☐';
        const b: SdtBlock = { t: 'sdt', info, blocks };
        out.push(b);
        break;
      }
      case 'w:ins': case 'w:moveTo': case 'w:customXml': case 'w:smartTag':
        out.push(...parseBody(n.c, ctx));
        break;
      case 'mc:AlternateContent': {
        const ch = first(n, 'mc:Choice');
        if (ch) out.push(...parseBody(ch.c, ctx));
        break;
      }
    }
  }
  groupBorders(out);
  return out;
}

function readLook(n: XNode | undefined) {
  const a = n?.a ?? {};
  const hex = parseInt(a['w:val'] ?? '04A0', 16);
  const flag = (name: string, bit: number) => (a[name] !== undefined ? a[name] === '1' || a[name] === 'true' : (hex & bit) !== 0);
  return {
    firstRow: flag('w:firstRow', 0x20), lastRow: flag('w:lastRow', 0x40),
    firstCol: flag('w:firstColumn', 0x80), lastCol: flag('w:lastColumn', 0x100),
    noHBand: flag('w:noHBand', 0x200), noVBand: flag('w:noVBand', 0x400),
  };
}

function condLayer(ts: TableStyle | undefined, look: ReturnType<typeof readLook>, ri: number, ci: number, span: number, nRows: number, nCols: number): TblLayer | undefined {
  if (!ts) return undefined;
  const order: string[] = [];
  const firstRow = look.firstRow && ri === 0;
  const lastRow = look.lastRow && ri === nRows - 1;
  const firstCol = look.firstCol && ci === 0;
  const lastCol = look.lastCol && ci + span >= nCols;
  if (!look.noVBand && !firstCol && !lastCol) {
    const idx = ci - (look.firstCol ? 1 : 0);
    order.push(Math.floor(idx / ts.colBand) % 2 === 0 ? 'band1Vert' : 'band2Vert');
  }
  if (!look.noHBand && !firstRow && !lastRow) {
    const idx = ri - (look.firstRow ? 1 : 0);
    order.push(Math.floor(idx / ts.rowBand) % 2 === 0 ? 'band1Horz' : 'band2Horz');
  }
  if (firstCol) order.push('firstCol');
  if (lastCol) order.push('lastCol');
  if (firstRow) order.push('firstRow');
  if (lastRow) order.push('lastRow');
  if (firstRow && firstCol) order.push('nwCell');
  if (firstRow && lastCol) order.push('neCell');
  if (lastRow && firstCol) order.push('swCell');
  if (lastRow && lastCol) order.push('seCell');

  let layer: TblLayer = { p: {}, r: {}, tc: {} };
  const apply = (l?: TblLayer) => {
    if (l) layer = { p: merge(layer.p, l.p), r: merge(layer.r, l.r), tc: mergeTc(layer.tc, l.tc) };
  };
  apply(ts.base);
  for (const k of order) apply(ts.cond[k]);
  return layer;
}

function collectRows(nodes: XNode[], out: { tr: XNode; sdt?: SdtInfo }[], ctx: Ctx, sdt?: SdtInfo) {
  for (const n of nodes) {
    if (n.n === 'w:tr') out.push({ tr: n, sdt });
    else if (n.n === 'w:sdt') collectRows(first(n, 'w:sdtContent')?.c ?? [], out, ctx, readSdtInfo(n, ctx, 'row'));
  }
}
function collectCells(nodes: XNode[], out: { tc: XNode; sdt?: SdtInfo }[], ctx: Ctx, sdt?: SdtInfo) {
  for (const n of nodes) {
    if (n.n === 'w:tc') out.push({ tc: n, sdt });
    else if (n.n === 'w:sdt') collectCells(first(n, 'w:sdtContent')?.c ?? [], out, ctx, readSdtInfo(n, ctx, 'cell'));
  }
}

function parseTable(tbl: XNode, ctx: Ctx): TableBlock {
  const th = ctx.th;
  const tblPr = first(tbl, 'w:tblPr');
  const styleId = val(first(tblPr, 'w:tblStyle')) ?? ctx.styles.defaultTable;
  const ts = ctx.styles.table(styleId);
  const look = readLook(first(tblPr, 'w:tblLook'));
  const tblBorders: Borders = mergeBorders(ts?.borders, readBorders(first(tblPr, 'w:tblBorders'), th));
  const tblMar = merge<CellMar>({ top: 0, bottom: 0, left: 7.2, right: 7.2 }, ts?.mar, readCellMar(first(tblPr, 'w:tblCellMar')));
  const tblShd = readShd(first(tblPr, 'w:shd'), th);

  let grid = kids(first(tbl, 'w:tblGrid'), 'w:gridCol').map((g) => twipToPx(Number(g.a['w:w'] ?? 0)));
  const items: { tr: XNode; sdt?: SdtInfo }[] = [];
  collectRows(tbl.c, items, ctx);

  if (!grid.length && items.length) {
    const cells: { tc: XNode }[] = [];
    collectCells(items[0].tr.c, cells as any, ctx);
    for (const { tc } of cells) {
      const tcPr = first(tc, 'w:tcPr');
      const span = Number(val(first(tcPr, 'w:gridSpan')) ?? 1);
      const w = twipToPx(Number(first(tcPr, 'w:tcW')?.a['w:w'] ?? 0)) || 80;
      for (let i = 0; i < span; i++) grid.push(w / span);
    }
  }
  const nCols = grid.length;
  const nRows = items.length;

  interface Pre { cell: Cell; ri: number; ci: number; direct: TcProps; layer?: TblLayer }
  const pre: Pre[] = [];
  const rows: Row[] = [];
  const open = new Map<number, Cell>();

  items.forEach(({ tr, sdt }, ri) => {
    const trPr = first(tr, 'w:trPr');
    const gridBefore = Number(val(first(trPr, 'w:gridBefore')) ?? 0);
    const row: Row = { cells: [], header: !!first(trPr, 'w:tblHeader') || undefined, cantSplit: !!first(trPr, 'w:cantSplit') || undefined, sdt, gridBefore };
    const hn = first(trPr, 'w:trHeight');
    if (hn) {
      row.height = twipToPx(Number(hn.a['w:val'] ?? 0));
      row.heightRule = hn.a['w:hRule'] === 'exact' ? 'exact' : 'atLeast';
    }
    let col = gridBefore;
    const tcs: { tc: XNode; sdt?: SdtInfo }[] = [];
    collectCells(tr.c, tcs, ctx);
    for (const { tc, sdt: csdt } of tcs) {
      const tcPr = first(tc, 'w:tcPr');
      const span = Math.max(1, Number(val(first(tcPr, 'w:gridSpan')) ?? 1));
      const vm = first(tcPr, 'w:vMerge');
      const vmv = vm ? vm.a['w:val'] ?? 'continue' : undefined;
      if (vmv === 'continue') {
        const o = open.get(col);
        if (o) o.rowSpan++;
        col += span;
        continue;
      }
      const direct = readTcPr(tcPr, th);
      const layer = condLayer(ts, look, ri, col, span, nRows, nCols);
      const pad = merge<CellMar>(tblMar, layer?.tc.mar, direct.mar);
      const width = grid.slice(col, col + span).reduce((a, b) => a + b, 0) || twipToPx(Number(first(tcPr, 'w:tcW')?.a['w:w'] ?? 0));
      const cellCtx: Ctx = {
        ...ctx,
        availW: Math.max(20, width - (pad.left ?? 0) - (pad.right ?? 0)),
        tableText: layer ? { p: layer.p, r: layer.r } : undefined,
      };
      const blocks = parseBody(tc.c.filter((x) => x.n !== 'w:tcPr'), cellCtx);
      if (!blocks.length) blocks.push({ t: 'p', props: {}, mark: merge<RunProps>(ctx.styles.defR, layer?.r), inlines: [] });
      const cell: Cell = {
        blocks, colSpan: span, rowSpan: 1, width, borders: {},
        pad: { top: pad.top ?? 0, right: pad.right ?? 0, bottom: pad.bottom ?? 0, left: pad.left ?? 0 },
        vAlign: direct.vAlign ?? layer?.tc.vAlign,
        sdt: csdt,
        noWrap: !!first(tcPr, 'w:noWrap') || undefined,
      };
      row.cells.push(cell);
      pre.push({ cell, ri, ci: col, direct, layer });
      if (vmv === 'restart') open.set(col, cell);
      else open.delete(col);
      col += span;
    }
    rows.push(row);
  });

  for (const { cell, ri, ci, direct, layer } of pre) {
    const lastRow = ri + cell.rowSpan - 1 >= nRows - 1;
    const lastCol = ci + cell.colSpan >= nCols;
    const edge: Borders = {
      top: ri === 0 ? tblBorders.top : tblBorders.insideH,
      bottom: lastRow ? tblBorders.bottom : tblBorders.insideH,
      left: ci === 0 ? tblBorders.left : tblBorders.insideV,
      right: lastCol ? tblBorders.right : tblBorders.insideV,
    };
    const strip = (b?: Borders): Borders | undefined =>
      b ? { top: b.top, bottom: b.bottom, left: b.left, right: b.right } : undefined;
    cell.borders = mergeBorders(edge, strip(layer?.tc.borders), strip(direct.borders));
    cell.bg = direct.shd ?? layer?.tc.shd ?? tblShd;
  }

  const wNode = first(tblPr, 'w:tblW');
  const gridSum = grid.reduce((a, b) => a + b, 0);
  let width = gridSum;
  if (!gridSum && wNode) {
    const wv = Number(wNode.a['w:w'] ?? 0);
    width = wNode.a['w:type'] === 'pct' ? (ctx.availW * wv) / 5000 : twipToPx(wv);
  }
  const jc = val(first(tblPr, 'w:jc'));
  const align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : 'left';
  let indent = twipToPx(Number(first(tblPr, 'w:tblInd')?.a['w:w'] ?? 0));
  if (ctx.compat < 15) indent -= tblMar.left ?? 0;

  if (first(tblPr, 'w:tblpPr')) warn(ctx, 'Floating tables are rendered inline');
  return { t: 'tbl', width, cols: grid, align, indent, rows };
}

function parseSectPr(sp: XNode, ctx: Ctx): SectionProps {
  const sz = first(sp, 'w:pgSz');
  const mar = first(sp, 'w:pgMar');
  const tw = (n: XNode | undefined, k: string, d: number) => twipToPx(Math.abs(Number(n?.a[k] ?? d)));
  const loadHF = (kind: 'w:headerReference' | 'w:footerReference'): HeaderFooterSet => {
    const set: HeaderFooterSet = {};
    for (const ref of kids(sp, kind)) {
      const type = (ref.a['w:type'] ?? 'default') as 'default' | 'first' | 'even';
      const rel = ctx.rels.get(ref.a['r:id'] ?? '');
      if (!rel) continue;
      const path = resolvePath(ctx.partDir, rel.target);
      let blocks = ctx.shared.parts.get(path);
      if (!blocks) {
        const xml = readText(ctx.files, path);
        const root = xml ? parseXml(xml) : undefined;
        const dir = path.slice(0, path.lastIndexOf('/') + 1);
        const rels = parseRels(readText(ctx.files, `${dir}_rels/${path.slice(dir.length)}.rels`));
        numberSdts(root);
        blocks = root ? parseBody(root.c, { ...ctx, rels, partDir: dir, partPath: path, tableText: undefined }) : [];
        ctx.shared.parts.set(path, blocks);
      }
      set[type] = blocks;
    }
    return set;
  };
  const w = tw(sz, 'w:w', 11906);
  const h = tw(sz, 'w:h', 16838);
  return {
    pageW: w, pageH: h,
    mt: tw(mar, 'w:top', 1440), mr: tw(mar, 'w:right', 1440), mb: tw(mar, 'w:bottom', 1440), ml: tw(mar, 'w:left', 1440),
    header: tw(mar, 'w:header', 720), footer: tw(mar, 'w:footer', 720), gutter: tw(mar, 'w:gutter', 0),
    titlePg: first(sp, 'w:titlePg') !== undefined && first(sp, 'w:titlePg')!.a['w:val'] !== '0',
    landscape: sz?.a['w:orient'] === 'landscape' || w > h,
    pgStart: first(sp, 'w:pgNumType')?.a['w:start'] ? Number(first(sp, 'w:pgNumType')!.a['w:start']) : undefined,
    headers: loadHF('w:headerReference'),
    footers: loadHF('w:footerReference'),
  };
}

export async function parseDocx(data: Uint8Array): Promise<DocModel> {
  const files = await unzip(data);
  const rootRels = parseRels(readText(files, '_rels/.rels'));
  let docPath = 'word/document.xml';
  for (const r of rootRels.values()) if (r.type.endsWith('/officeDocument')) docPath = resolvePath('', r.target);
  const docXml = readText(files, docPath);
  if (!docXml) throw new Error('word/document.xml is missing from the archive: not a DOCX file');

  const dir = docPath.slice(0, docPath.lastIndexOf('/') + 1);
  const rels = parseRels(readText(files, `${dir}_rels/${docPath.slice(dir.length)}.rels`));
  const relPath = (suffix: string, fallback: string) => {
    for (const r of rels.values()) if (r.type.endsWith(suffix)) return resolvePath(dir, r.target);
    return fallback;
  };

  const th = parseTheme(readText(files, relPath('/theme', `${dir}theme/theme1.xml`)));
  const styles = new Styles(readText(files, relPath('/styles', `${dir}styles.xml`)), th);
  const numbering = new Numbering(readText(files, relPath('/numbering', `${dir}numbering.xml`)), th);

  const sRoot = (() => { const x = readText(files, relPath('/settings', `${dir}settings.xml`)); return x ? parseXml(x) : undefined; })();
  const compatNode = kids(first(sRoot, 'w:compat'), 'w:compatSetting').find((c) => c.a['w:name'] === 'compatibilityMode');
  const compat = compatNode ? Number(compatNode.a['w:val']) : 12;
  const settings = {
    evenAndOdd: !!first(sRoot, 'w:evenAndOddHeaders'),
    compat,
    defaultTab: twipToPx(Number(val(first(sRoot, 'w:defaultTabStop')) ?? 720)),
  };

  const root = parseXml(docXml);
  numberSdts(root);
  const body = first(root, 'w:body');
  if (!body) throw new Error('w:body not found');

  const shared: Shared = { sdtN: 0, fnN: 0, fields: [], warnings: [], fieldStack: [], images: new Map(), parts: new Map() };
  const ctx: Ctx = { files, th, styles, numbering, rels, partDir: dir, partPath: docPath, shared, compat, availW: 624 };
  
  const firstSect = deep(body, 'w:sectPr');
  if (firstSect) {
    const sz = first(firstSect, 'w:pgSz'); const mar = first(firstSect, 'w:pgMar');
    ctx.availW = twipToPx(Number(sz?.a['w:w'] ?? 11906) - Number(mar?.a['w:left'] ?? 1440) - Number(mar?.a['w:right'] ?? 1440));
  }

  const bodySect = first(body, 'w:sectPr');
  const blocks = parseBody(body.c.filter((n) => n.n !== 'w:sectPr'), ctx);

  const sections: Section[] = [];
  let cur: Block[] = [];
  for (const b of blocks) {
    cur.push(b);
    if (b.t === 'p' && b.sect) {
      sections.push({ props: b.sect, blocks: cur });
      b.sect = undefined;
      cur = [];
    }
  }
  const finalProps = bodySect ? parseSectPr(bodySect, ctx) : parseSectPr({ n: 'w:sectPr', a: {}, c: [] }, ctx);
  if (cur.length || !sections.length) sections.push({ props: finalProps, blocks: cur });

  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1].props, b = sections[i].props;
    for (const k of ['default', 'first', 'even'] as const) {
      if (!b.headers[k] && a.headers[k]) b.headers[k] = a.headers[k];
      if (!b.footers[k] && a.footers[k]) b.footers[k] = a.footers[k];
    }
  }

  return { sections, fields: shared.fields, settings, warnings: shared.warnings };
}
