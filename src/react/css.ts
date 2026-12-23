import type { CSSProperties } from 'react';
import type { Border, Borders, ParaProps, Paragraph, RunProps } from '../core';
import { fontRatio, fontStack } from './fonts';

export const AUTO_SPACING_PX = (14 * 96) / 72;
const PT = 96 / 72;

export const hex = (c?: string): string | undefined => (c && c.toUpperCase() !== 'AUTO' ? `#${c}` : undefined);

export function lineHeightPx(pr: ParaProps, s: RunProps): number {
  const sizePx = (s.size ?? 11) * PT;
  const natural = fontRatio(s) * sizePx;
  const rule = pr.lineRule ?? 'auto';
  const line = pr.line ?? 1;
  if (rule === 'exact') return line;
  if (rule === 'atLeast') return Math.max(line, natural);
  return natural * line;
}

export function runCss(s: RunProps, pr: ParaProps): CSSProperties {
  const css: CSSProperties = {};
  css.fontFamily = fontStack(s);
  const base = s.size ?? 11;
  const scaled = s.vertAlign === 'superscript' || s.vertAlign === 'subscript' ? base * 0.65 : base;
  css.fontSize = `${scaled * PT}px`;
  css.lineHeight = `${lineHeightPx(pr, s)}px`;
  if (s.bold) css.fontWeight = 700;
  if (s.italic) css.fontStyle = 'italic';
  const deco: string[] = [];
  if (s.underline && s.underline !== 'none') deco.push('underline');
  if (s.strike || s.dstrike) deco.push('line-through');
  if (deco.length) {
    css.textDecorationLine = deco.join(' ');
    const u = s.underline ?? '';
    if (u.startsWith('double') || s.dstrike) css.textDecorationStyle = 'double';
    else if (u.startsWith('dotted')) css.textDecorationStyle = 'dotted';
    else if (u.startsWith('dash') || u.startsWith('dot')) css.textDecorationStyle = 'dashed';
    else if (u.startsWith('wave')) css.textDecorationStyle = 'wavy';
    if (u.includes('Heavy') || u === 'thick') css.textDecorationThickness = '2px';
  }
  const col = hex(s.color);
  if (col) css.color = col;
  if (s.highlight) css.backgroundColor = s.highlight;
  else if (s.shd) css.backgroundColor = `#${s.shd}`;
  if (s.caps) css.textTransform = 'uppercase';
  if (s.smallCaps && !s.caps) css.fontVariantCaps = 'small-caps';
  if (s.spacing) css.letterSpacing = `${s.spacing * PT}px`;
  if (s.vertAlign === 'superscript') css.verticalAlign = 'super';
  else if (s.vertAlign === 'subscript') css.verticalAlign = 'sub';
  if (s.position) { css.position = 'relative'; css.top = `${-s.position * PT}px`; }
  return css;
}

export function borderCss(b: Border | null | undefined): string | undefined {
  if (b === undefined) return undefined;
  if (b === null) return 'none';
  return `${b.width}px ${b.style} ${b.color}`;
}

export function bordersToCss(b: Borders): CSSProperties {
  const css: CSSProperties = {};
  const t = borderCss(b.top), r = borderCss(b.right), bo = borderCss(b.bottom), l = borderCss(b.left);
  if (t) css.borderTop = t;
  if (r) css.borderRight = r;
  if (bo) css.borderBottom = bo;
  if (l) css.borderLeft = l;
  return css;
}

export interface Spacing { top: number; bottom: number }

export function paragraphSpacing(p: Paragraph, prev?: { t: string; styleId?: string; props?: ParaProps }, next?: { t: string; styleId?: string }): Spacing {
  const pr = p.props;
  let top = pr.beforeAuto ? AUTO_SPACING_PX : pr.spBefore ?? 0;
  let bottom = pr.afterAuto ? AUTO_SPACING_PX : pr.spAfter ?? 0;
  if (pr.contextual) {
    if (prev?.t === 'p' && prev.styleId === p.styleId) top = 0;
    if (next?.t === 'p' && next.styleId === p.styleId) bottom = 0;
  }
  if (pr.beforeAuto && prev?.t === 'p' && prev.props?.afterAuto) top = 0;
  return { top, bottom };
}

export function paraCss(p: Paragraph, sp: Spacing): CSSProperties {
  const pr = p.props;
  const css: CSSProperties = {};
  css.textAlign = pr.jc === 'both' ? 'justify' : pr.jc ?? 'left';
  css.marginTop = sp.top;
  css.marginBottom = sp.bottom;
  css.marginLeft = pr.indLeft ?? 0;
  css.marginRight = pr.indRight ?? 0;
  css.textIndent = pr.indFirst ?? 0;
  css.fontFamily = fontStack(p.mark);
  css.fontSize = `${(p.mark.size ?? 11) * PT}px`;
  css.lineHeight = `${lineHeightPx(pr, p.mark)}px`;
  if (pr.shd) css.backgroundColor = `#${pr.shd}`;
  if (pr.bidi) css.direction = 'rtl';
  const b = pr.bdr;
  if (b) {
    const sides: [keyof NonNullable<ParaProps['bdr']>, 'Top' | 'Bottom' | 'Left' | 'Right'][] = [['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']];
    for (const [k, S] of sides) {
      const v = b[k];
      if (v) {
        (css as any)[`border${S}`] = borderCss(v);
        (css as any)[`padding${S}`] = v.space ?? 0;
      }
    }
  }
  return css;
}
