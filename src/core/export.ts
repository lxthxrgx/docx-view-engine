import { unzip, zipWrite } from './zip';
import type { SdtInfo } from './types';

export type FieldValue = string | boolean;

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (t: string) => esc(t).replace(/"/g, '&quot;');
const EDITABLE = new Set(['text', 'richText', 'dropDown', 'comboBox', 'date', 'checkbox']);

function endOf(xml: string, start: number, tag: string): number {
  const re = new RegExp(`<(/?)${tag}(?=[\\s>/])[^>]*>`, 'g');
  re.lastIndex = start;
  let depth = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const closing = m[1] === '/';
    const selfClosing = m[0].endsWith('/>');
    if (closing) depth--;
    else if (!selfClosing) depth++;
    if (depth === 0) return m.index + m[0].length;
  }
  return -1;
}

function patchSdt(sdt: string, info: SdtInfo, value: FieldValue): string {
  const cs = /<w:sdtContent(?=[\s>/])[^>]*>/.exec(sdt);
  if (!cs) return sdt;
  const contentStart = cs.index + cs[0].length;
  const contentEndTag = sdt.lastIndexOf('</w:sdtContent>');
  if (contentEndTag < contentStart) return sdt;

  let head = sdt.slice(0, cs.index);
  const content = sdt.slice(contentStart, contentEndTag);
  const tail = sdt.slice(contentEndTag);

  head = head.replace(/<w:showingPlcHdr(?:\s[^>]*)?\/>/g, '');

  if (info.type === 'checkbox') {
    const on = value === true;
    head = head.replace(/(<w14:checked\s+w14:val=")[^"]*(")/, `$1${on ? '1' : '0'}$2`);
    const sym = on ? '\u2612' : '\u2610';
    const newContent = /<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/.test(content)
      ? content.replace(/(<w:t(?:\s[^>]*)?>)[\s\S]*?(<\/w:t>)/, `$1${sym}$2`)
      : `<w:r><w:t>${sym}</w:t></w:r>`;
    return head + cs[0] + newContent + tail;
  }

  const text = String(value);
  const run = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/.exec(content);
  let rPr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run?.[1] ?? '')?.[0] ?? '';

  rPr = rPr.replace(/<w:rStyle\s+w:val="[^"]*[Pp]laceholder[^"]*"\s*\/>/g, '');
  if (/^<w:rPr>\s*<\/w:rPr>$/.test(rPr)) rPr = '';
  const runs = text
    .split(/\r?\n/)
    .map((line, i) => `${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(line)}</w:t>`)
    .join('');
  return head + cs[0] + `<w:r>${rPr}${runs}</w:r>` + tail;
}

function patchTitle(sdt: string, title: string): string {
  const cs = /<w:sdtContent(?=[\s>/])/.exec(sdt);
  if (!cs) return sdt;
  let head = sdt.slice(0, cs.index);
  const rest = sdt.slice(cs.index);
  const alias = `<w:alias w:val="${escAttr(title)}"/>`;

  if (/<w:alias(?=[\s>/])[^>]*\/>/.test(head)) {
    head = head.replace(/<w:alias(?=[\s>/])[^>]*\/>/, alias);
  } else if (/<w:sdtPr(?=[\s>/])[^>]*\/>/.test(head)) {
    head = head.replace(/<w:sdtPr(?=[\s>/])[^>]*\/>/, `<w:sdtPr>${alias}</w:sdtPr>`);
  } else if (/<w:sdtPr(?=[\s>/])[^>]*>/.test(head)) {
    if (/<\/w:rPr>/.test(head)) head = head.replace(/<\/w:rPr>/, `</w:rPr>${alias}`);
    else head = head.replace(/(<w:sdtPr(?=[\s>/])[^>]*>)/, `$1${alias}`);
  } else {
    head = head.replace(/(<w:sdt(?=[\s>/])[^>]*>)/, `$1<w:sdtPr>${alias}</w:sdtPr>`);
  }
  return head + rest;
}

export async function exportDocx(
  source: Uint8Array,
  fields: SdtInfo[],
  values: Record<string, FieldValue>,
  titles: Record<string, string> = {},
): Promise<Uint8Array> {
  const files = await unzip(source);
  const byPart = new Map<string, { info: SdtInfo; value?: FieldValue; title?: string }[]>();
  for (const f of fields) {
    if (f.idx < 0) continue;
    const v = f.level === 'inline' && EDITABLE.has(f.type) ? values[f.uid] : undefined;
    const t = titles[f.uid]?.trim() || undefined;
    if (v === undefined && t === undefined) continue;
    if (!byPart.has(f.part)) byPart.set(f.part, []);
    byPart.get(f.part)!.push({ info: f, value: v, title: t });
  }

  const dec = new TextDecoder('utf-8');
  const enc = new TextEncoder();
  for (const [part, edits] of byPart) {
    const bytes = files.get(part);
    if (!bytes) continue;
    let xml = dec.decode(bytes);
    const starts: number[] = [];
    const re = /<w:sdt(?=[\s>/])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml))) starts.push(m.index);

    edits.sort((a, b) => b.info.idx - a.info.idx);
    for (const { info, value, title } of edits) {
      const s = starts[info.idx];
      if (s === undefined) continue;
      const e = endOf(xml, s, 'w:sdt');
      if (e < 0) continue;
      let sdt = xml.slice(s, e);
      if (value !== undefined) sdt = patchSdt(sdt, info, value);
      if (title !== undefined) sdt = patchTitle(sdt, title);
      xml = xml.slice(0, s) + sdt + xml.slice(e);
    }
    files.set(part, enc.encode(xml));
  }
  return zipWrite(files);
}
