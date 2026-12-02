import type { DropletBody }   from '../core/index.js';
import type { DropletConfig } from '../core/index.js';
import { JELLY_THUMB_CONFIG } from '../core/jelly.js';

import { calmDamping }      from '../utilities/index.js';
import { emit }             from '../utilities/index.js';
import { integrateSpring }  from '../utilities/index.js';
import type { Size }        from '../utilities/index.js';

import { PALETTE }          from '../theme/index.js';

import type { Shape }       from './index.js';

export const LEGACY_THUMB_CONFIG: Partial<DropletConfig> = JELLY_THUMB_CONFIG;

// The cap is lowered with the impulse, since wave() sizes a ripple from it
export const THUMB_CONFIG: Partial<DropletConfig> = { ...JELLY_THUMB_CONFIG, maxBulge: 20.31 };

export interface ThumbSize {
  width: number;
  height: number;
  thumb: number;
  track: number;
}

// px; widths mirror each component's CSS
export function thumbSizes (small: number, medium: number, large: number): Record<Size, ThumbSize> {
  return {
    small:  { width: small,  height: 30, thumb: 24, track: 9 },
    medium: { width: medium, height: 36, thumb: 28, track: 12 },
    large:  { width: large,  height: 44, thumb: 34, track: 14 },
  };
}

export function thumbSizeKey (element: Element): Size {
  const size = (element.getAttribute('size') || 'medium').toLowerCase();

  return size === 'small' || size === 'large' ? size : 'medium';
}

// The base body is the track capsule; the thumbs ride on top
export function trackShape (width: number, height: number, track: number): Shape {
  const trackH = height || track;

  return { width, height: trackH, radius: trackH / 2 };
}

// px
export function thumbTravel (trackW: number, thumb: number): number {
  return Math.max(0, trackW - thumb);
}

export const ACCENT_COLOR = `var(--jelly-accent, var(--droplet-accent, ${PALETTE['background-accent']}))`;
export const TRACK_COLOR  = `var(--jelly-track, var(--droplet-track, ${PALETTE['background-neutral']}))`;

export function fillTrack (ctx: CanvasRenderingContext2D, cx: number, cy: number, width: number, height: number, track: string, accent: string, from: number, to: number): void {
  const left = Math.min(from, to);

  ctx.beginPath();
  ctx.roundRect(cx - width / 2, cy - height / 2, width, height, height / 2);
  ctx.fillStyle = track;
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.fillRect(cx + left, cy - height / 2, Math.max(from, to) - left, height);
}

export class ThumbMotion {

  x = 0;
  velocity = 0;
  target = 0;
  pressScale = 1;
  pressVelocity = 0;
  scaleX = 1;
  scaleY = 1;

  snap (): void {
    this.x        = this.target;
    this.velocity = 0;
  }

  // Also updates the body; true once the thumb, its press, and the body all rest
  step (body: DropletBody, dt: number, held: boolean, gain: number, reduced: boolean): boolean {
    if (reduced) {
      this.snap();
    } else {
      [this.x, this.velocity] = integrateSpring(this.x, this.velocity, this.target, 310, calmDamping(310, 22, gain), dt);
    }

    // An uneven stretch forms a pointy tail
    const speed = Math.abs(this.velocity);

    if (speed > 6) {
      body.lean = Math.sign(this.velocity);
    }

    const drive = reduced ? 0 : Math.min(1, speed / 550) * gain;

    body.leanAmount = reduced ? 0 : Math.min(body.height * 0.12, speed * 0.0045);

    const pressTarget = held && !reduced ? 1 + 0.12 * gain : 1;
    const pressAccel  = (pressTarget - this.pressScale) * 420 - this.pressVelocity * 28;

    this.pressVelocity += pressAccel * dt;
    this.pressScale    += this.pressVelocity * dt;

    const stretch = 1 + drive * 0.32;

    this.scaleX = stretch * this.pressScale;
    this.scaleY = (1 / Math.sqrt(stretch)) * this.pressScale;

    body.update(dt);

    return this.resting(body);
  }

  resting (body: DropletBody): boolean {
    return body.isResting() &&
      Math.abs(this.target - this.x) < 0.2 &&
      Math.abs(this.velocity) < 0.5 &&
      Math.abs(this.pressScale - 1) < 0.001 &&
      Math.abs(this.pressVelocity) < 0.001;
  }

}

export type DragOutcome = 'commit' | 'cancel' | 'recover' | 'supersede';

export interface DragHost extends HTMLElement, EventListenerObject {
  readonly isDisabled: boolean;
  readonly value: string;
  pressedInside (path: EventTarget[]): boolean;
  // Called after the gesture clears, before the drag-end events
  dragReleased (commit: boolean): void;
  restoreValue (value: string): void;
}

// A cancel restores the value from the press; commit, and a recovery that moved it, fire change
export class ThumbDrag implements EventListenerObject {

  pointerId: number | null = null;
  pointerType = '';
  captor: HTMLElement | null = null;
  start = '';
  doc: Document | null = null;
  view: Window | null = null;

  // follow: the host also hears window pointermove, pointerup, and pointercancel
  constructor (readonly host: DragHost, readonly follow = false) {}

  get active (): boolean {
    return this.pointerId !== null;
  }

  get bound (): boolean {
    return this.doc !== null;
  }

  // A new primary press of the same pointer type means the last release was missed
  admit (event: PointerEvent): boolean {
    if (this.pointerId === null) return true;
    if (!event.isPrimary || event.pointerType !== this.pointerType) return false;

    this.end('recover');

    return this.host.isConnected && !this.host.isDisabled && this.pointerId === null;
  }

  begin (event: PointerEvent): void {
    this.pointerType = event.pointerType;
    this.pointerId   = event.pointerId;
    this.start       = this.host.value;
    this.bind();
  }

  capture (captor: HTMLElement, pointerId: number): void {
    this.captor = captor;

    try {
      captor.setPointerCapture(pointerId);
    } catch {
      // Pointer gone
    }
  }

  // Moving with no button held means its pointerup was lost
  lostRelease (event: PointerEvent): boolean {
    if (event.buttons !== 0) return false;

    this.end('recover');

    return true;
  }

  endFor (event: PointerEvent, outcome: DragOutcome): void {
    if (event.pointerId === this.pointerId) this.end(outcome);
  }

  end (outcome: DragOutcome): void {
    const id = this.pointerId;

    if (id === null) return;

    const captor = this.captor;

    this.pointerId = null;
    this.captor    = null;

    if (captor?.hasPointerCapture(id)) captor.releasePointerCapture(id);

    this.unbind();

    const host    = this.host;
    const changed = host.value !== this.start;

    host.dragReleased(outcome === 'commit');

    if (outcome === 'cancel' && changed) {
      const previous = host.value;

      host.restoreValue(this.start);
      if (host.value !== previous) emit(host, 'input');
    } else if (outcome === 'commit' || (outcome === 'recover' && changed)) {
      emit(host, 'change');
    }
  }

  handleEvent (event: Event): void {
    if (event.type === 'pointerdown') {
      this.recoverOutsidePress(event as PointerEvent);
    } else if (event.type === 'blur' || this.doc?.hidden) {
      this.end('cancel');
    }
  }

  recoverOutsidePress (event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0 || event.pointerType !== this.pointerType) return;
    if (this.host.pressedInside(event.composedPath())) return;

    this.end('recover');
  }

  bind (): void {
    if (this.doc) return;

    this.doc  = this.host.ownerDocument;
    // Kept, since a removed iframe's document loses its defaultView before the unbind
    this.view = this.doc.defaultView;
    this.listen('addEventListener');
  }

  unbind (): void {
    if (!this.doc) return;

    this.listen('removeEventListener');
    this.doc  = null;
    this.view = null;
  }

  listen (method: 'addEventListener' | 'removeEventListener'): void {
    const doc  = this.doc!;
    const view = this.view;

    view?.[method]('pointerdown', this, true);
    view?.[method]('blur', this);
    doc[method]('visibilitychange', this);

    for (const type of this.follow ? ['pointermove', 'pointerup', 'pointercancel'] : []) {
      view?.[method](type, this.host);
    }
  }

}
