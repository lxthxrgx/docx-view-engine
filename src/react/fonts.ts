import type { RunProps } from '../core';

const STACKS: Record<string, string> = {
  'times new roman': '"Times New Roman", "Liberation Serif", Tinos, Times, serif',
  arial: 'Arial, "Liberation Sans", Arimo, Helvetica, sans-serif',
  calibri: 'Calibri, Carlito, "Segoe UI", Arial, sans-serif',
  'calibri light': '"Calibri Light", Calibri, Carlito, "Segoe UI", Arial, sans-serif',
  cambria: 'Cambria, Caladea, Georgia, "Times New Roman", serif',
  'courier new': '"Courier New", "Liberation Mono", Cousine, monospace',
  consolas: 'Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace',
  verdana: 'Verdana, "DejaVu Sans", sans-serif',
  tahoma: 'Tahoma, "DejaVu Sans", sans-serif',
  georgia: 'Georgia, "DejaVu Serif", serif',
  'segoe ui': '"Segoe UI", "Selawik", "DejaVu Sans", sans-serif',
  aptos: 'Aptos, "Segoe UI", Carlito, Calibri, Arial, sans-serif',
  'aptos display': '"Aptos Display", Aptos, "Segoe UI", Carlito, Arial, sans-serif',
  'aptos narrow': '"Aptos Narrow", "Arial Narrow", Carlito, Arial, sans-serif',
  'arial narrow': '"Arial Narrow", "Liberation Sans Narrow", Arial, sans-serif',
  'trebuchet ms': '"Trebuchet MS", "DejaVu Sans", sans-serif',
  garamond: 'Garamond, "EB Garamond", Georgia, serif',
  'comic sans ms': '"Comic Sans MS", "Comic Neue", cursive, sans-serif',
  'cambria math': '"Cambria Math", Cambria, Caladea, serif',
  'ms gothic': '"MS Gothic", "Segoe UI Symbol", "DejaVu Sans", sans-serif',
  'segoe ui symbol': '"Segoe UI Symbol", "DejaVu Sans", sans-serif',
};

const RATIO: Record<string, number> = {
  'times new roman': 1.149, arial: 1.149, calibri: 1.22, 'calibri light': 1.22, cambria: 1.172,
  'courier new': 1.133, consolas: 1.17, verdana: 1.215, tahoma: 1.207, georgia: 1.136,
  'segoe ui': 1.33, aptos: 1.2, 'aptos display': 1.2, 'aptos narrow': 1.2, 'arial narrow': 1.149,
  'trebuchet ms': 1.16, garamond: 1.12, 'comic sans ms': 1.39, 'ms gothic': 1.0,
};

const key = (n: string) => n.trim().toLowerCase();

export function fontStack(r: RunProps): string {
  const names: string[] = [];
  for (const n of [r.fAscii ?? r.fHAnsi, r.fHAnsi, r.fEa, r.fCs]) if (n && !names.includes(n)) names.push(n);
  if (!names.length) return STACKS['times new roman'];
  const parts = names.map((n) => STACKS[key(n)] ?? `"${n.replace(/"/g, '')}"`);
  const last = parts[parts.length - 1];
  if (!/(serif|monospace|cursive)$/.test(last)) parts.push('sans-serif');
  return parts.join(', ');
}

export function fontRatio(r: RunProps): number {
  const n = r.fAscii ?? r.fHAnsi;
  return (n && RATIO[key(n)]) || 1.2;
}
