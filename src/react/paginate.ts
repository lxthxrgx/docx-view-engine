import type { Block } from '../core';

export interface BlockMeasure {
  h: number;
  mt: number;
  atoms: [number, number][];
  forced: number[];
}
export interface Slice { bi: number; y0: number; y1: number }
export interface PageSlices { slices: Slice[]; auto: boolean }

type Iv = [number, number];

function mergeIv(list: Iv[], tol: number): Iv[] {
  const s = list.filter((x) => x[1] - x[0] > 0).sort((a, b) => a[0] - b[0]);
  const out: Iv[] = [];
  for (const iv of s) {
    const last = out[out.length - 1];
    if (last && iv[0] < last[1] - tol) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

function lineBoxes(p: HTMLElement, top: number): Iv[] {
  const frags: Iv[] = [];
  p.querySelectorAll<HTMLElement>('.r, .mk, .tab, img').forEach((el) => {
    if (el.tagName === 'IMG') {
      const ps = el.parentElement ? getComputedStyle(el.parentElement) : null;
      const gp = el.parentElement?.parentElement ? getComputedStyle(el.parentElement.parentElement) : null;
      if (ps && (ps.position === 'absolute' || ps.cssFloat !== 'none' || gp?.position === 'absolute' || gp?.cssFloat !== 'none')) return;
    }
    const lh = parseFloat(getComputedStyle(el).lineHeight);
    for (const r of Array.from(el.getClientRects())) {
      if (r.height === 0) continue;
      const extra = Number.isFinite(lh) ? Math.max(0, (lh - r.height) / 2) : 0;
      frags.push([r.top - extra - top, r.bottom + extra - top]);
    }
  });
  if (!frags.length) {
    const r = p.getBoundingClientRect();
    return [[r.top - top, r.bottom - top]];
  }
  return mergeIv(frags, 1);
}

export function measureSection(col: HTMLElement, blocks: Block[]): BlockMeasure[] {
  const out: BlockMeasure[] = [];
  const mbs = Array.from(col.children) as HTMLElement[];
  mbs.forEach((mb, bi) => {
    const r0 = mb.getBoundingClientRect();
    const top = r0.top;
    const atoms: Iv[] = [];
    const allLines: Iv[] = [];
    const b = blocks[bi];
    mb.querySelectorAll<HTMLElement>('p.p').forEach((p) => {
      const lines = lineBoxes(p, top);
      allLines.push(...lines);
      const n = lines.length;
      const topLevel = p.parentElement === mb;
      if (topLevel && b?.t === 'p') {
        const keep = b.props.keepLines;
        const widow = b.props.widowControl !== false;
        if (n === 1 || keep || (widow && n < 4)) atoms.push([lines[0][0], lines[n - 1][1]]);
        else if (widow) {
          atoms.push([lines[0][0], lines[1][1]]);
          for (let i = 2; i < n - 2; i++) atoms.push(lines[i]);
          atoms.push([lines[n - 2][0], lines[n - 1][1]]);
        } else atoms.push(...lines);
      } else atoms.push(...lines);
    });
    mb.querySelectorAll<HTMLElement>('tr[data-cs]').forEach((tr) => {
      const r = tr.getBoundingClientRect();
      atoms.push([r.top - top, r.bottom - top]);
    });
    const forced: number[] = [];
    mb.querySelectorAll<HTMLElement>('.pb').forEach((pb) => {
      const r = pb.getBoundingClientRect();
      const mid = (r.top + r.bottom) / 2 - top;
      const line = allLines.find((l) => mid >= l[0] - 0.5 && mid <= l[1] + 0.5);
      forced.push(line ? line[1] : r.bottom - top);
    });
    const fe = mb.firstElementChild as HTMLElement | null;
    const mt = fe && fe.tagName === 'P' ? parseFloat(getComputedStyle(fe).marginTop) || 0 : 0;
    out.push({ h: r0.height, mt, atoms: mergeIv(atoms, 0.5), forced: forced.sort((a, c) => a - c) });
  });
  return out;
}

const firstPara = (b: Block): Extract<Block, { t: 'p' }> | undefined =>
  b.t === 'p' ? b : b.t === 'sdt' ? b.blocks.map(firstPara).find(Boolean) : undefined;

function snap(y: number, atoms: Iv[]): number {
  for (const [a, b] of atoms) if (a < y - 0.01 && y < b - 0.01) return a;
  return y;
}

export function layoutSection(blocks: Block[], ms: BlockMeasure[], avail: (pageIdx: number) => number): PageSlices[] {
  const pages: PageSlices[] = [];
  let cur: PageSlices = { slices: [], auto: false };
  let used = 0;

  const closePage = (auto: boolean, carry = false) => {
    const prev = cur;
    pages.push(prev);
    cur = { slices: [], auto };
    used = 0;
    if (carry) {
      while (prev.slices.length > 1) {
        const s = prev.slices[prev.slices.length - 1];
        const fp = firstPara(blocks[s.bi]);
        if (blocks[s.bi].t !== 'p' || !fp?.props.keepNext || s.y0 > 0.5 || s.y1 < ms[s.bi].h - 0.5) break;
        prev.slices.pop();
        cur.slices.unshift(s);
        used += s.y1 - s.y0;
      }
    }
  };
  const place = (bi: number, y0: number, y1: number) => {
    cur.slices.push({ bi, y0, y1 });
    used += y1 - y0;
  };

  for (let bi = 0; bi < blocks.length; bi++) {
    const m = ms[bi];
    const H = m.h;
    let off = 0;
    if (firstPara(blocks[bi])?.props.pageBreakBefore && cur.slices.length) closePage(false);

    for (let guard = 0; guard < 5000; guard++) {
      const availH = avail(pages.length);
      const sup = cur.slices.length === 0 && cur.auto && off === 0 ? m.mt : 0;
      const start = off + sup;
      const remaining = availH - used;

      const fc = m.forced.find((y) => y > start + 0.5 && y <= H + 0.5);
      if (fc !== undefined && fc - start <= remaining + 0.5) {
        place(bi, start, fc);
        closePage(false);
        off = fc;
        if (fc >= H - 0.5 || !m.atoms.some((a) => a[1] > fc + 0.5)) break;
        continue;
      }
      if (H - start <= remaining + 0.5) { place(bi, start, H); break; }

      const y = snap(start + remaining, m.atoms);
      if (y > start + 1) { place(bi, start, y); closePage(true); off = y; continue; }
      if (cur.slices.length > 0) { closePage(true, off === 0); continue; }
      const hard = start + Math.max(remaining, 10);
      place(bi, start, Math.min(hard, H));
      closePage(true);
      off = Math.min(hard, H);
      if (off >= H - 0.5) break;
    }
  }
  if (cur.slices.length || !pages.length) pages.push(cur);
  return pages;
}
