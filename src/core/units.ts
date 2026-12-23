export const twipToPx = (t: number): number => t / 15;
export const emuToPx = (e: number): number => e / 9525;
export const ptToPx = (p: number): number => (p * 96) / 72;

export function ConvertPPI(twip: number): number {
  return Math.round((twip / 1440) * 96);
}
