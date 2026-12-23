'use client';
import './docx.css';
import type { CSSProperties } from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Block, DocModel, FieldValue, HeaderFooterSet, SdtInfo, SectionProps } from '../core';
import { BlockList, BlockView, FieldCtx, PageNumCtx } from './Blocks';
import { layoutSection, measureSection } from './paginate';
import type { Slice } from './paginate';
import { fixTabs } from './tabs';

interface PageData {
  sec: number;
  pageNo: number;
  slices: Slice[];
  top: number;
  bottom: number;
  header?: Block[];
  footer?: Block[];
}

export interface DocxPagesProps {
  doc: DocModel;
  zoom?: number;
  highlight?: boolean;
  values?: Record<string, FieldValue>;
  titles?: Record<string, string>;
  selected?: string | null;
  onSelect?: (field: SdtInfo | null) => void;
  onPageCount?: (count: number) => void;
  className?: string;
}

const NO_VALUES: Record<string, FieldValue> = {};
const NO_TITLES: Record<string, string> = {};
const contentW = (p: SectionProps) => p.pageW - p.ml - p.mr - p.gutter;

export function DocxPages({
  doc, zoom = 1, highlight = false, values = NO_VALUES, titles = NO_TITLES,
  selected = null, onSelect, onPageCount, className,
}: DocxPagesProps) {
  const [layout, setLayout] = useState<{ doc: DocModel; pages: PageData[] } | null>(null);
  const pages = layout?.doc === doc ? layout.pages : null;
  const measureRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const hfs = useMemo(() => {
    const list: { blocks: Block[]; width: number }[] = [];
    doc.sections.forEach((s) => {
      for (const set of [s.props.headers, s.props.footers]) {
        for (const k of ['default', 'first', 'even'] as const) {
          const b = set[k];
          if (b && !list.some((x) => x.blocks === b)) list.push({ blocks: b, width: contentW(s.props) });
        }
      }
    });
    return list;
  }, [doc]);

  const compute = useCallback(() => {
    const root = measureRef.current;
    if (!root) return;
    fixTabs(root, doc.settings.defaultTab);
    const hfH = hfs.map((_, i) => root.querySelector<HTMLElement>(`[data-hf="${i}"]`)?.getBoundingClientRect().height ?? 0);
    const heightOf = (b?: Block[]) => (b ? hfH[hfs.findIndex((x) => x.blocks === b)] ?? 0 : 0);
    const out: PageData[] = [];

    doc.sections.forEach((sec, si) => {
      const col = root.querySelector<HTMLElement>(`.mcol[data-sec="${si}"]`);
      if (!col) return;
      const ms = measureSection(col, sec.blocks);
      const P = sec.props;
      const startNo = P.pgStart ?? (out.length ? out[out.length - 1].pageNo + 1 : 1);
      const pick = (set: HeaderFooterSet, idx: number, no: number) =>
        P.titlePg && idx === 0 ? set.first : doc.settings.evenAndOdd && no % 2 === 0 ? set.even : set.default;
      const geom = (idx: number) => {
        const no = startNo + idx;
        const h = pick(P.headers, idx, no);
        const f = pick(P.footers, idx, no);
        return {
          h, f,
          top: Math.max(P.mt, h ? P.header + heightOf(h) : 0),
          bottom: Math.max(P.mb, f ? P.footer + heightOf(f) : 0),
        };
      };
      const lay = layoutSection(sec.blocks, ms, (idx) => P.pageH - geom(idx).top - geom(idx).bottom);
      lay.forEach((pg, idx) => {
        const g = geom(idx);
        out.push({ sec: si, pageNo: startNo + idx, slices: pg.slices, top: g.top, bottom: g.bottom, header: g.h, footer: g.f });
      });
    });
    setLayout({ doc, pages: out });
  }, [doc, hfs]);

  useLayoutEffect(() => { compute(); }, [compute, values]);
  useEffect(() => {
    if (!document.fonts) return;
    let alive = true;
    document.fonts.ready.then(() => { if (alive) compute(); });
    return () => { alive = false; };
  }, [compute]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || !pages) return;
    const z = el.style.getPropertyValue('--dv-zoom');
    el.style.setProperty('--dv-zoom', '1');
    fixTabs(el, doc.settings.defaultTab);
    el.style.setProperty('--dv-zoom', z);
  }, [pages, doc]);

  const total = pages?.length ?? 0;
  useEffect(() => { if (total) onPageCount?.(total); }, [total, onPageCount]);

  const select = useCallback((f: SdtInfo | null) => onSelect?.(f), [onSelect]);
  const fieldCtx = useMemo(() => ({ highlight, selected, select, values, titles }), [highlight, selected, select, values, titles]);

  return (
    <FieldCtx.Provider value={fieldCtx}>
      <div className={className ? `dv-doc ${className}` : 'dv-doc'} onClick={() => select(null)}>
        <div className="dv-list" ref={listRef} style={{ '--dv-zoom': zoom } as CSSProperties}>
          {pages?.map((pg, n) => {
            const sec = doc.sections[pg.sec];
            const P = sec.props;
            const cw = contentW(P);
            const left = P.ml + P.gutter;
            return (
              <div key={n} className="dv-sheet" style={{ width: P.pageW * zoom, height: P.pageH * zoom }}>
              <div className="dv-page" style={{ width: P.pageW, height: P.pageH }}>
                <PageNumCtx.Provider value={{ page: pg.pageNo, total, ml: left }}>
                  {pg.header && <div className="dv-hf" data-tabref style={{ left, top: P.header, width: cw }}><BlockList blocks={pg.header} /></div>}
                  <div className="dv-body" data-tabref style={{ left, top: pg.top, width: cw, height: P.pageH - pg.top - pg.bottom }}>
                    {pg.slices.map((s, k) => (
                      <div key={k} className="dv-slice" style={{ height: s.y1 - s.y0 }}>
                        <div className="mb" style={{ transform: `translateY(${-s.y0}px)` }}>
                          <BlockView b={sec.blocks[s.bi]} prev={sec.blocks[s.bi - 1]} next={sec.blocks[s.bi + 1]} />
                        </div>
                      </div>
                    ))}
                  </div>
                  {pg.footer && <div className="dv-hf" data-tabref style={{ left, bottom: P.footer, width: cw }}><BlockList blocks={pg.footer} /></div>}
                </PageNumCtx.Provider>
              </div>
              </div>
            );
          })}
        </div>

        <div className="dv-clip" aria-hidden>
          <div className="dv-measure" ref={measureRef}>
            {doc.sections.map((s, si) => (
              <div key={si} className="mcol" data-sec={si} data-tabref style={{ width: contentW(s.props) }}>
                {s.blocks.map((b, bi) => (
                  <div className="mb" key={bi}><BlockView b={b} prev={s.blocks[bi - 1]} next={s.blocks[bi + 1]} /></div>
                ))}
              </div>
            ))}
            {hfs.map((h, i) => (
              <div key={i} className="mhf" data-hf={i} data-tabref style={{ width: h.width }}><BlockList blocks={h.blocks} /></div>
            ))}
          </div>
        </div>
      </div>
    </FieldCtx.Provider>
  );
}
