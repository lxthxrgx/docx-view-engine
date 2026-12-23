import type { FieldValue } from './export';
import type { SdtInfo } from './types';

const EDITABLE = new Set(['text', 'richText', 'dropDown', 'comboBox', 'date', 'checkbox']);

export const isEditable = (f: SdtInfo) => f.level === 'inline' && EDITABLE.has(f.type);

export function isEmptyField(f: SdtInfo, v: FieldValue | undefined): boolean {
  if (!isEditable(f) || f.type === 'checkbox') return false;
  if (typeof v === 'string') return v === '';
  return f.placeholder || !f.text.trim();
}

export const fieldKey = (f: SdtInfo) => f.tag || f.alias || f.uid;
