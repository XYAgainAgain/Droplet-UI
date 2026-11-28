let scrollLocks = 0;
let savedStyles: Array<[name: string, value: string, priority: string]> = [];

// Ref-counted so stacked modals share one lock; padding-inline-end fills the scrollbar gap in LTR and RTL
export function lockScroll (): void {
  if (scrollLocks++ > 0) {
    return;
  }

  const barWidth = window.innerWidth - document.documentElement.clientWidth;
  const style    = document.body.style;

  savedStyles = ['overflow-x', 'overflow-y', 'padding-inline-end'].map((name): [string, string, string] => [name, style.getPropertyValue(name), style.getPropertyPriority(name)]);
  style.overflow = 'hidden';

  if (barWidth > 0) {
    style.paddingInlineEnd = `${barWidth}px`;
  }
}

export function unlockScroll (): void {
  if (scrollLocks === 0) {
    return;
  }

  if (--scrollLocks > 0) {
    return;
  }

  for (const [name, value, priority] of savedStyles) {
    if (value) document.body.style.setProperty(name, value, priority);
    else document.body.style.removeProperty(name);
  }
}
