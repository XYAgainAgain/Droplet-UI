interface ScrollLock {
  count: number;
  style: CSSStyleDeclaration;
  savedStyles: Array<[name: string, value: string, priority: string]>;
}

const locks = new WeakMap<Document, ScrollLock>();

// Ref-counted for stacked modals; padding-inline-end fills the scrollbar gap in either direction
export function lockScroll (doc = document): void {
  const lock = locks.get(doc);
  if (lock) {
    lock.count++;
    return;
  }

  const body = doc.body;
  if (!body) return;

  const clientWidth = doc.documentElement.clientWidth;
  const barWidth = (doc.defaultView?.innerWidth ?? clientWidth) - clientWidth;
  const style = body.style;
  const savedStyles = ['overflow-x', 'overflow-y', 'padding-inline-end'].map((name): [string, string, string] => [name, style.getPropertyValue(name), style.getPropertyPriority(name)]);

  locks.set(doc, { count: 1, style, savedStyles });
  style.overflow = 'hidden';

  if (barWidth > 0) {
    style.paddingInlineEnd = `${barWidth}px`;
  }
}

export function unlockScroll (doc = document): void {
  const lock = locks.get(doc);
  if (!lock || --lock.count > 0) return;

  locks.delete(doc);
  for (const [name, value, priority] of lock.savedStyles) {
    if (value) lock.style.setProperty(name, value, priority);
    else lock.style.removeProperty(name);
  }
}
