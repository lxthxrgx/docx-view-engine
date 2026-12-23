interface Stop { pos: number; val: string; leader?: string }

const LEADER: Record<string, [string, number]> = {
  dot: ['.', 0.25], middleDot: ['·', 0.25], hyphen: ['-', 0.33], underscore: ['_', 0.5], heavy: ['_', 0.5],
};

export function fixTabs(root: HTMLElement, defaultTab: number): void {
  const paras = root.querySelectorAll<HTMLElement>('p.p[data-tabs]');
  paras.forEach((p) => {
    const tabs = Array.from(p.querySelectorAll<HTMLElement>('.tab'));
    if (!tabs.length) return;
    const custom: Stop[] = JSON.parse(p.dataset.tabs || '[]').filter((s: Stop) => s.val !== 'clear' && s.val !== 'bar');
    const ind = Number(p.dataset.ind || 0);
    if (ind > 0) custom.push({ pos: ind, val: 'left' });
    custom.sort((a, b) => a.pos - b.pos);

    const ref = (p.closest('[data-tabref]') as HTMLElement | null) ?? p.parentElement!;
    const cs = getComputedStyle(ref);
    const originOf = () => ref.getBoundingClientRect().left + parseFloat(cs.paddingLeft || '0') + parseFloat(cs.borderLeftWidth || '0');

    tabs.forEach((t) => { t.style.width = '0px'; t.textContent = '\u200B'; });
    const origin = originOf();
    const lastCustom = custom.length ? custom[custom.length - 1].pos : 0;

    tabs.forEach((t, idx) => {
      const x = t.getBoundingClientRect().left - origin;
      let stop: Stop | undefined = custom.find((s) => s.pos > x + 0.5);
      if (!stop) {
        const from = Math.max(x, lastCustom);
        stop = { pos: (Math.floor((from + 0.5) / defaultTab) + 1) * defaultTab, val: 'left' };
      }
      let w = stop.pos - x;
      if (stop.val === 'right' || stop.val === 'center') {
        const r = document.createRange();
        r.setStartAfter(t);
        const next = tabs[idx + 1];
        if (next) r.setEndBefore(next);
        else r.setEnd(p, p.childNodes.length);
        const segW = r.getBoundingClientRect().width;
        w = stop.val === 'right' ? w - segW : w - segW / 2;
      }
      w = Math.max(0, w);
      t.style.width = `${w}px`;
      const ld = stop.leader && LEADER[stop.leader];
      if (ld && w > 4) {
        const fs = parseFloat(getComputedStyle(t).fontSize) || 14;
        t.textContent = ld[0].repeat(Math.ceil(w / (ld[1] * fs)));
      }
    });
  });
}
