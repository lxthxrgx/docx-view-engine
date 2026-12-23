'use client';
import React, { createContext, memo, useContext } from 'react';
import type { CSSProperties } from 'react';
import type { Block, Cell, FieldValue, Inline, Paragraph, RunProps, SdtInfo, TableBlock } from '../core';
import { bordersToCss, paraCss, paragraphSpacing, runCss } from './css';

export const PageNumCtx = createContext({ page: 1, total: 1, ml: 0 });
export interface FieldState {
  highlight: boolean;
  selected: string | null;
  select: (info: SdtInfo | null) => void;
  values: Record<string, FieldValue>;
  titles: Record<string, string>;
}
export const FieldCtx = createContext<FieldState>({ highlight: true, selected: null, select: () => {}, values: {}, titles: {} });

const TYPE_LABEL: Record<string, string> = {
  richText: 'Rich text', text: 'Text', dropDown: 'Drop-down list', comboBox: 'Combo box',
  date: 'Date', checkbox: 'Check box', picture: 'Picture', docPart: 'Building block', group: 'Group',
  citation: 'Citation', bibliography: 'Bibliography', equation: 'Equation', repeating: 'Repeating section',
};
export const sdtTitle = (i: SdtInfo, titles?: Record<string, string>) => titles?.[i.uid] || i.alias || i.tag || TYPE_LABEL[i.type] || 'Field';

function sdtProps(info: SdtInfo, fc: FieldState, kind: 'i' | 'b' | 'c', overridden = false) {
  const cls = ['sdt', `sdt-${kind}`, `sdt-t-${info.type}`];
  if (!fc.highlight) cls.push('sdt-off');
  if (info.placeholder && !overridden) cls.push('sdt-ph');
  if (fc.selected === info.uid) cls.push('sdt-sel');
  return {
    className: cls.join(' '),
    'data-sdt': info.uid,
    'data-title': sdtTitle(info, fc.titles),
    title: `${sdtTitle(info, fc.titles)}${info.tag ? ` [${info.tag}]` : ''}`,
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); fc.select(info); },
  };
}

type ParaPr = Paragraph['props'];

function ImageView({ im, pr }: { im: Extract<Inline, { t: 'image' }>; pr: ParaPr }) {
  const { ml } = useContext(PageNumCtx);
  const style: CSSProperties = { width: im.w, height: im.h };
  let img: React.ReactNode;
  if (im.crop) {
    const [l, t, r, b] = im.crop;
    const iw = im.w / (1 - l - r), ih = im.h / (1 - t - b);
    img = (
      <span style={{ display: 'inline-block', position: 'relative', overflow: 'hidden', ...style }}>
        <img src={im.src} alt={im.alt ?? ''} style={{ position: 'absolute', width: iw, height: ih, left: -l * iw, top: -t * ih, maxWidth: 'none' }} />
      </span>
    );
  } else {
    img = <img src={im.src} alt={im.alt ?? ''} style={{ ...style, maxWidth: 'none', verticalAlign: 'baseline' }} />;
  }
  const wrapStyle: CSSProperties = im.rot ? { display: 'inline-block', transform: `rotate(${im.rot}deg)` } : {};
  const a = im.anchor;
  if (!a) return im.rot ? <span style={wrapStyle}>{img}</span> : <>{img}</>;
  if (a.wrap === 'square') {
    const right = a.hAlign === 'right' || (!a.hAlign && a.hOff > 250);
    return <span style={{ ...wrapStyle, float: right ? 'right' : 'left', margin: `${a.distT}px ${a.distR}px ${a.distB}px ${a.distL}px` }}>{img}</span>;
  }
  if (a.wrap === 'topBottom') {
    const m = a.hAlign === 'center' ? '0 auto' : a.hAlign === 'right' ? '0 0 0 auto' : '0';
    return <span style={{ ...wrapStyle, display: 'block', width: im.w, margin: m, marginTop: a.distT, marginBottom: a.distB }}>{img}</span>;
  }
  const fromPage = a.hRel === 'page';
  const left = a.hAlign === 'center' ? undefined : a.hAlign === 'right' ? undefined : a.hOff - (pr.indLeft ?? 0) - (fromPage ? ml : 0);
  const st: CSSProperties = { ...wrapStyle, position: 'absolute', top: a.vAlign ? 0 : a.vOff, zIndex: a.behind ? -1 : 1, lineHeight: 0 };
  if (a.hAlign === 'center') { st.left = '50%'; st.transform = `translateX(-50%) ${wrapStyle.transform ?? ''}`; }
  else if (a.hAlign === 'right') st.right = 0;
  else st.left = left;
  return <span style={st}>{img}</span>;
}

function InlineView({ i, pr }: { i: Inline; pr: ParaPr }) {
  const fc = useContext(FieldCtx);
  const pn = useContext(PageNumCtx);
  switch (i.t) {
    case 'text': {
      if (i.s.vanish) return null;
      return <span className="r" style={runCss(i.s, pr)}>{i.text}</span>;
    }
    case 'tab': return <span className="tab" style={runCss(i.s, pr)} data-tab>{'\u200B'}</span>;
    case 'br':
      if (i.page) return <><span className="pb" data-pb />{!i.last && <br />}</>;
      return <br />;
    case 'image': return <ImageView im={i} pr={pr} />;
    case 'link':
      return (
        <a className="lnk" href={i.href || undefined} target={i.href.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">
          {i.children.map((c, k) => <InlineView key={k} i={c} pr={pr} />)}
        </a>
      );
    case 'sdt': {
      const ov = fc.values[i.info.uid];
      let content: React.ReactNode;
      if (ov !== undefined) {
        const s0: RunProps = firstStyle(i.children) ?? {};
        const st: RunProps = i.info.placeholder ? { ...s0, color: undefined } : s0;
        const text = typeof ov === 'boolean' ? (ov ? '☒' : '☐') : ov || '\u200B';
        content = <span className="r" style={runCss(st, pr)}>{text}</span>;
      } else content = i.children.map((c, k) => <InlineView key={k} i={c} pr={pr} />);
      return <span {...sdtProps(i.info, fc, 'i', ov !== undefined)}>{content}</span>;
    }
    case 'field':
      return <span className="r" style={runCss(i.s, pr)}>{i.kind === 'PAGE' ? pn.page : pn.total}</span>;
  }
}

function firstStyle(list: Inline[]): RunProps | undefined {
  for (const i of list) {
    if (i.t === 'text') return i.s;
    if (i.t === 'link' || i.t === 'sdt') { const r = firstStyle(i.children); if (r) return r; }
  }
  return undefined;
}

const hasAnchor = (inl: Inline[]): boolean =>
  inl.some((i) => (i.t === 'image' && !!i.anchor && i.anchor.wrap === 'none') || ((i.t === 'link' || i.t === 'sdt') && hasAnchor(i.children)));
const hasTab = (inl: Inline[]): boolean =>
  inl.some((i) => i.t === 'tab' || ((i.t === 'link' || i.t === 'sdt') && hasTab(i.children)));

const ParagraphView = memo(function ParagraphView({ p, prev, next }: { p: Paragraph; prev?: Block; next?: Block }) {
  const sp = paragraphSpacing(p, prev as any, next as any);
  const css = paraCss(p, sp);
  if (hasAnchor(p.inlines)) css.position = 'relative';
  const L = p.list;
  const last = p.inlines[p.inlines.length - 1];
  const needsTail = last && last.t === 'br' && !last.page;
  const tabbed = hasTab(p.inlines) || (L && L.suff === 'tab' && L.hanging <= 0);
  const markCss = runCss(p.mark, p.props);
  return (
    <p
      className="p"
      style={css}
      data-style={p.styleId}
      data-tabs={tabbed ? JSON.stringify(p.props.tabs ?? []) : undefined}
      data-ind={tabbed ? p.props.indLeft ?? 0 : undefined}
    >
      {L && (L.suff === 'tab' && L.hanging > 0 ? (
        <span className="mk" style={{ ...runCss(L.markerStyle, p.props), display: 'inline-block', minWidth: L.hanging, textIndent: 0 }}>{L.marker}</span>
      ) : (
        <>
          <span className="r" style={runCss(L.markerStyle, p.props)}>{L.marker}{L.suff === 'space' ? ' ' : ''}</span>
          {L.suff === 'tab' && <span className="tab" style={markCss} data-tab>{'\u200B'}</span>}
        </>
      ))}
      {p.inlines.map((i, k) => <InlineView key={k} i={i} pr={p.props} />)}
      {needsTail && <span className="r" style={markCss}>{'\u200B'}</span>}
      {p.inlines.length === 0 && <span style={markCss}><br /></span>}
    </p>
  );
});

function CellView({ c, lastCol }: { c: Cell; lastCol?: boolean }) {
  const fc = useContext(FieldCtx);
  const st: CSSProperties = {
    padding: `${c.pad.top}px ${c.pad.right}px ${c.pad.bottom}px ${c.pad.left}px`,
    background: c.bg ? `#${c.bg}` : undefined,
    verticalAlign: c.vAlign === 'center' ? 'middle' : c.vAlign === 'bottom' ? 'bottom' : 'top',
    whiteSpace: c.noWrap ? 'nowrap' : undefined,
    ...bordersToCss(c.borders),
  };
  const extra = c.sdt ? sdtProps(c.sdt, fc, 'c') : {};
  return (
    <td colSpan={c.colSpan} rowSpan={c.rowSpan > 1 ? c.rowSpan : undefined} style={st} data-tabref {...extra}>
      <BlockList blocks={c.blocks} />
    </td>
  );
}

const TableView = memo(function TableView({ t }: { t: TableBlock }) {
  const st: CSSProperties = { width: t.width };
  if (t.align === 'center') { st.marginLeft = 'auto'; st.marginRight = 'auto'; }
  else if (t.align === 'right') { st.marginLeft = 'auto'; }
  else st.marginLeft = t.indent;
  return (
    <table className="t" style={st}>
      <colgroup>{t.cols.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
      <tbody>
        {t.rows.map((r, ri) => (
          <tr key={ri} style={r.height ? { height: r.height } : undefined} data-cs={r.cantSplit ? '' : undefined} data-hdr={r.header ? '' : undefined}>
            {r.gridBefore > 0 && <td colSpan={r.gridBefore} className="gb" />}
            {r.cells.map((c, ci) => <CellView key={ci} c={c} />)}
          </tr>
        ))}
      </tbody>
    </table>
  );
});

export const BlockView = memo(function BlockView({ b, prev, next }: { b: Block; prev?: Block; next?: Block }) {
  const fc = useContext(FieldCtx);
  if (b.t === 'p') return <ParagraphView p={b} prev={prev} next={next} />;
  if (b.t === 'tbl') return <TableView t={b} />;
  return (
    <div {...sdtProps(b.info, fc, 'b')}>
      <BlockList blocks={b.blocks} />
    </div>
  );
});

export function BlockList({ blocks }: { blocks: Block[] }) {
  return (
    <div className="blocks">
      {blocks.map((b, i) => <BlockView key={i} b={b} prev={blocks[i - 1]} next={blocks[i + 1]} />)}
    </div>
  );
}
