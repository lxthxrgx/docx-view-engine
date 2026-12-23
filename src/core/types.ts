export interface RunProps {
  fAscii?: string;
  fHAnsi?: string;
  fEa?: string;
  fCs?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: string;
  strike?: boolean;
  dstrike?: boolean;
  color?: string;
  highlight?: string;
  shd?: string;
  vertAlign?: 'superscript' | 'subscript' | 'baseline';
  caps?: boolean;
  smallCaps?: boolean;
  vanish?: boolean;
  spacing?: number;
  position?: number;
}

export interface Border {
  style: string;
  width: number;
  color: string;
  space?: number;
}

export interface Borders {
  top?: Border | null;
  left?: Border | null;
  bottom?: Border | null;
  right?: Border | null;
  insideH?: Border | null;
  insideV?: Border | null;
}

export interface CellMar {
  top?: number;
  left?: number;
  bottom?: number;
  right?: number;
}

export interface TabStop {
  pos: number;
  val: string;
  leader?: string;
}

export interface ParaProps {
  jc?: 'left' | 'center' | 'right' | 'both';
  indLeft?: number;
  indRight?: number;
  indFirst?: number;
  spBefore?: number;
  spAfter?: number;
  beforeAuto?: boolean;
  afterAuto?: boolean;
  line?: number;
  lineRule?: 'auto' | 'exact' | 'atLeast';
  contextual?: boolean;
  keepNext?: boolean;
  keepLines?: boolean;
  pageBreakBefore?: boolean;
  widowControl?: boolean;
  shd?: string;
  bdr?: { top?: Border | null; left?: Border | null; bottom?: Border | null; right?: Border | null; between?: Border | null };
  tabs?: TabStop[];
  numId?: string;
  ilvl?: number;
  outline?: number;
  bidi?: boolean;
}

export type SdtType =
  | 'richText'
  | 'text'
  | 'dropDown'
  | 'comboBox'
  | 'date'
  | 'checkbox'
  | 'picture'
  | 'docPart'
  | 'group'
  | 'citation'
  | 'bibliography'
  | 'equation'
  | 'repeating';

export interface SdtInfo {
  uid: string;
  part: string;
  idx: number;
  id?: string;
  type: SdtType;
  level: 'block' | 'inline' | 'cell' | 'row';
  alias?: string;
  tag?: string;
  lock?: string;
  placeholder: boolean;
  multiline?: boolean;
  items?: { display: string; value: string }[];
  dateFormat?: string;
  checked?: boolean;
  appearance?: string;
  color?: string;
  bound?: boolean;
  text: string;
}

export interface ListInfo {
  marker: string;
  markerStyle: RunProps;
  suff: 'tab' | 'space' | 'nothing';
  hanging: number;
}

export type Inline =
  | { t: 'text'; text: string; s: RunProps }
  | { t: 'tab'; s: RunProps }
  | { t: 'br'; s: RunProps; page?: boolean; last?: boolean }
  | { t: 'image'; src: string; w: number; h: number; alt?: string; crop?: [number, number, number, number]; rot?: number; anchor?: ImageAnchor; s: RunProps }
  | { t: 'link'; href: string; children: Inline[] }
  | { t: 'sdt'; info: SdtInfo; children: Inline[] }
  | { t: 'field'; kind: 'PAGE' | 'NUMPAGES'; s: RunProps };

export interface ImageAnchor {
  wrap: 'none' | 'square' | 'topBottom';
  behind: boolean;
  hRel: string;
  vRel: string;
  hAlign?: string;
  vAlign?: string;
  hOff: number;
  vOff: number;
  distL: number;
  distR: number;
  distT: number;
  distB: number;
}

export interface Paragraph {
  t: 'p';
  styleId?: string;
  props: ParaProps;
  mark: RunProps;
  inlines: Inline[];
  list?: ListInfo;
  sect?: SectionProps;
}

export interface Cell {
  blocks: Block[];
  colSpan: number;
  rowSpan: number;
  width: number;
  bg?: string;
  borders: Borders;
  pad: { top: number; right: number; bottom: number; left: number };
  vAlign?: 'top' | 'center' | 'bottom';
  sdt?: SdtInfo;
  noWrap?: boolean;
}

export interface Row {
  cells: Cell[];
  height?: number;
  heightRule?: 'atLeast' | 'exact';
  header?: boolean;
  cantSplit?: boolean;
  sdt?: SdtInfo;
  gridBefore: number;
}

export interface TableBlock {
  t: 'tbl';
  width: number;
  cols: number[];
  align: 'left' | 'center' | 'right';
  indent: number;
  rows: Row[];
}

export interface SdtBlock {
  t: 'sdt';
  info: SdtInfo;
  blocks: Block[];
}

export type Block = Paragraph | TableBlock | SdtBlock;

export interface HeaderFooterSet {
  default?: Block[];
  first?: Block[];
  even?: Block[];
}

export interface SectionProps {
  pageW: number;
  pageH: number;
  mt: number;
  mr: number;
  mb: number;
  ml: number;
  header: number;
  footer: number;
  gutter: number;
  titlePg: boolean;
  landscape: boolean;
  pgStart?: number;
  headers: HeaderFooterSet;
  footers: HeaderFooterSet;
}

export interface Section {
  props: SectionProps;
  blocks: Block[];
}

export interface DocModel {
  sections: Section[];
  fields: SdtInfo[];
  settings: { evenAndOdd: boolean; compat: number; defaultTab: number };
  warnings: string[];
}
