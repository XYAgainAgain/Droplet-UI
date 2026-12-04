import type { DropletBody }      from '../core/index.js';
import { triggerHaptic }         from '../utilities/index.js';

import type { DropletElement }   from './index.js';
import type { WirePressOptions } from './types.js';

// Slotted content a press must not capture away from
const INTERACTIVE = 'a[href], button, input, select, textarea, summary, label, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])';

export interface PointerGeometry {
  screenX: number;
  screenY: number;
  inverse?: [number, number, number, number];
  sx: number;
  sy: number;
}

const probeSets = new WeakMap<Element, { layer: HTMLElement; points: HTMLElement[] }>();

export function pointerGeometry (el: DropletElement): PointerGeometry {
  const root = el.shadowRoot;
  let probes = probeSets.get(el);

  if (root && probes?.layer.parentNode !== root) {
    const layer = el.ownerDocument.createElement('div');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText = 'all:initial;display:block;position:absolute;inset:0;visibility:hidden;pointer-events:none;overflow:hidden';
    const points = [[0, 0], [100, 0], [0, 100]].map(([x, y]) => {
      const span = el.ownerDocument.createElement('span');
      span.style.cssText = `all:initial;display:block;position:absolute;left:${x}%;top:${y}%;width:0;height:0;visibility:hidden;pointer-events:none`;
      layer.append(span);
      return span;
    });
    root.append(layer);
    probes = { layer, points };
    probeSets.set(el, probes);
  }

  const box = el.jellyBox();
  const rect = el.getBoundingClientRect();
  const sx = el.offsetWidth > 0 ? rect.width / el.offsetWidth : 1;
  const sy = el.offsetHeight > 0 ? rect.height / el.offsetHeight : 1;
  const geometry: PointerGeometry = { screenX: box.screenX, screenY: box.screenY, sx: sx > 0.001 ? sx : 1, sy: sy > 0.001 ? sy : 1 };

  if (probes) {
    const style = getComputedStyle(probes.layer);
    const width = parseFloat(style.width);
    const height = parseFloat(style.height);
    const [o, x, y] = probes.points.map((probe) => probe.getBoundingClientRect());
    const ax = (x!.left - o!.left) / width;
    const ay = (x!.top - o!.top) / width;
    const bx = (y!.left - o!.left) / height;
    const by = (y!.top - o!.top) / height;
    const det = ax * by - bx * ay;
    const deviation = Math.max(Math.abs(ax - 1), Math.abs(ay), Math.abs(bx), Math.abs(by - 1));

    if (Math.abs(det) > 1e-6 && deviation > 1e-4) {
      geometry.inverse = [by / det, -bx / det, -ay / det, ax / det];
    }
  }

  return geometry;
}

// Capture retargets the click, so a press on a slotted control stays uncaptured; nodeType, since an iframe's nodes fail instanceof
export function pressStartsOnControl (event: Event, surface: Element): boolean {
  const path = event.composedPath();

  return path.slice(0, path.indexOf(surface)).some((node) => (node as Node).nodeType === 1 && (node as Element).matches(INTERACTIVE));
}

/* uncaptured is `native: false`; button acts on Enter keydown and Space keyup */
export type PressMode = 'native' | 'uncaptured' | 'button';

export interface PressOptions extends WirePressOptions {
  /* Overrides `native` */
  mode?: PressMode;
  /* Link semantics: Enter presses, Space neither presses nor activates */
  enterOnly?: boolean;
  // The rest apply in button mode only
  /* Runs on Enter keydown and on an uncanceled Space keyup */
  activate?: (key: 'Enter' | ' ') => void;
  /* A pointer press vibrates, a key press never does */
  haptic?: boolean;
  /* `event` is null for a key press */
  press?: (event: PointerEvent | null) => void;
  /* Runs once nothing holds the press */
  release?: (hold: boolean) => void;
  /* False keeps the dent where the pointer went down */
  follow?: boolean;
  /* A canceled keydown never presses, and a canceled Space keyup never activates */
  cancelable?: boolean;
  /* False lets a pointer release, cancel, or capture loss drop the dent while a key holds it */
  keysHold?: boolean;
  /* One key holds at a time, the other is ignored, and either key's keyup lets go */
  oneKey?: boolean;
  /* Read at keydown; false makes that key press activate nothing */
  armed?: () => boolean;
}

const isPressKey = (event: KeyboardEvent): boolean => event.key === 'Enter' || event.key === ' ';
const isEnter = (event: KeyboardEvent): boolean => event.key === 'Enter';

// One pointer at a time; capture loss releases
export class PressController {

  pointerId: number | null = null;
  enterHeld = false;
  spaceArmed = false;
  private key = false;
  private spaceActivates = false;
  private wiring?: AbortController;
  private fallback?: AbortController;
  private disabled?: () => boolean;
  private release: (hold: boolean) => void;
  private element?: HTMLElement;
  private mode: PressMode = 'native';
  private guarded?: HTMLElement;
  activationPointerId: number | null = null;
  cancelClick = false;
  private cancelExpiry = 0;

  constructor (private readonly host: DropletElement) {
    this.release = (hold) => host.releaseBody(hold);
  }

  get keyHeld (): boolean {
    return this.key || this.enterHeld || this.spaceArmed;
  }

  set keyHeld (value: boolean) {
    this.key = value;
    if (!value) this.enterHeld = this.spaceArmed = this.spaceActivates = false;
  }

  get held (): boolean {
    return this.pointerId !== null || this.keyHeld;
  }

  wire (element: HTMLElement, options: PressOptions = {}): void {
    const { keyboard = true, disabled = () => this.host.hasAttribute('disabled'), native = true, enterOnly = false } = options;
    const mode = options.mode ?? (native ? 'native' : 'uncaptured');

    // Runs while the old mode, element, and release are still set
    if (this.wiring) {
      this.cancel();
      this.wiring.abort();
    }

    this.wiring    = new AbortController();
    this.pointerId = null;
    this.disabled  = disabled;
    this.element   = element;
    this.mode      = mode;
    this.release   = options.release ?? ((hold) => this.host.releaseBody(hold));

    if (mode === 'button') {
      this.wireButton(element, disabled, options, this.wiring.signal);
    } else {
      this.wireNative(element, disabled, keyboard, mode === 'native', this.wiring.signal, enterOnly ? isEnter : isPressKey);
    }
  }

  // wire()'s capture lets a release outside the button click it, so that click is canceled; a later call moves the guard
  guard (button: HTMLElement): void {
    // The click is composed, so the host needs the guard too; one listener reference, so a repeat call adds nothing
    if (!this.guarded) this.host.addEventListener('click', this.cancelOutsideRelease, { capture: true });

    this.guarded?.removeEventListener('click', this.cancelOutsideRelease);
    this.guarded = button;
    button.addEventListener('click', this.cancelOutsideRelease);
  }

  // detail is 0 on a keyboard or click() activation, and a click outside the button isn't the released one
  private readonly cancelOutsideRelease = (event: Event): void => {
    if (!this.cancelClick || (event as MouseEvent).detail === 0 || !this.guarded || !event.composedPath().includes(this.guarded)) {
      return;
    }

    this.cancelClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  cancel (keepGuard = false): void {
    const held = this.held;
    const id = this.pointerId;

    this.keyHeld = false;
    this.pointerId = null;
    this.dropFallback();

    if (!keepGuard) {
      this.finishActivation();
      if (this.mode === 'button' && id !== null && this.element?.hasPointerCapture(id)) this.element.releasePointerCapture(id);
    }

    if (held) this.release(false);
  }

  cancelIfDisabled (): void {
    if (this.disabled?.()) this.cancel();
  }

  // Capture loss lands on the document, so a press held at removal would block the next one after reinsertion
  disconnect (body: DropletBody | null): void {
    if (this.held || body?.state.pointerActive) {
      this.pointerId = null;
      this.keyHeld = false;
      body?.release(false);
    } else if (body?.mode === 'droplet') {
      body.release(false);
    }

    this.dropFallback();
    this.activationPointerId = null;
    this.cancelClick = false;
    clearTimeout(this.cancelExpiry);
  }

  private armActivation (element: HTMLElement, event: PointerEvent): void {
    if (element !== this.guarded || event.button !== 0) return;

    this.activationPointerId = event.pointerId;
    this.cancelClick = false;
    clearTimeout(this.cancelExpiry);
  }

  private finishActivation (event?: PointerEvent): void {
    const element = this.guarded;
    if (!element || this.activationPointerId === null || (event && event.pointerId !== this.activationPointerId)) return;

    this.activationPointerId = null;
    this.cancelClick = false;

    if (event?.type !== 'pointerup' || event.button !== 0) return;

    const rect = element.getBoundingClientRect();
    this.cancelClick = event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom;

    // A release without a click must not suppress a later gesture.
    if (this.cancelClick) {
      this.cancelExpiry = window.setTimeout(() => { this.cancelClick = false; }, 0);
    }
  }

  private capture (element: HTMLElement, event: PointerEvent): boolean {
    try {
      element.setPointerCapture(event.pointerId);
      return true;
    } catch {
      return false;
    }
  }

  private dropFallback (): void {
    this.fallback?.abort();
    this.fallback = undefined;
  }

  private wireNative (element: HTMLElement, disabled: () => boolean, keyboard: boolean, native: boolean, signal: AbortSignal, pressKey = isPressKey): void {
    const host = this.host;

    element.addEventListener('pointerdown', (event) => {
      if (disabled() || this.pointerId !== null) {
        return;
      }

      this.pointerId = event.pointerId;
      this.armActivation(element, event);

      if (native || !host.pressStartsOnControl(event, element)) {
        // An uncaptured release off the surface never reaches it
        if (!this.capture(element, event) && native) {
          this.fallback = new AbortController();
          element.addEventListener('pointerleave', endPress, { signal: this.fallback.signal });
        }
      }

      host.pressAt(event.clientX, event.clientY);
      triggerHaptic();
    }, { signal });

    element.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.pointerId) {
        host.moveAt(event.clientX, event.clientY);
      }
    }, { signal });

    const endPress = (event: PointerEvent): void => {
      const hold = event.type === 'pointerup' && !disabled();

      // A blur keeps the activation guard up, so the release that follows must reach it
      if (event.pointerId !== this.pointerId) {
        if (event.type !== 'pointerleave') this.finishActivation(event);
        return;
      }

      this.pointerId = null;
      this.dropFallback();
      this.finishActivation(hold ? event : undefined);
      this.release(hold);
    };

    element.addEventListener('pointerup', endPress, { signal });
    element.addEventListener('pointercancel', endPress, { signal });
    element.addEventListener('lostpointercapture', endPress, { signal });

    // An uncaptured press has no capture to lose
    if (!native) {
      element.addEventListener('pointerleave', endPress, { signal });
    }

    if (!keyboard) {
      return;
    }

    element.addEventListener('keydown', (event) => {
      if (!pressKey(event)) {
        return;
      }

      if (!native) {
        if (event.target !== element || disabled()) {
          return;
        }

        event.preventDefault();
      }

      if (this.key || event.repeat || disabled()) {
        return;
      }

      this.key = true;
      // Matches pressAt()'s default, so a keypress deforms like a center pointer press
      host.centerPulse(1.12);
      triggerHaptic();
    }, { signal });

    // release() kicks the body, so a keyup with nothing held skips it
    element.addEventListener('keyup', (event) => {
      if (!pressKey(event) || !this.key) {
        return;
      }

      this.key = false;
      this.release(!disabled());
    }, { signal });

    element.addEventListener('blur', () => {
      const held = this.held;
      this.cancel(true);

      if (native && !held) this.release(false);
    }, { signal });
  }

  // A key or pointer that holds the press keeps the dent
  private settle (hold: boolean): void {
    if (!this.held) this.release(hold);
  }

  private wireButton (element: HTMLElement, disabled: () => boolean, options: PressOptions, signal: AbortSignal): void {
    const host = this.host;
    const { activate, haptic = true, follow = true, cancelable = false, keysHold = true, oneKey = false, armed = () => true } = options;
    const press = options.press ?? ((event) => event ? host.pressAt(event.clientX, event.clientY, 1) : host.centerPulse());

    element.addEventListener('pointerdown', (event) => {
      if (disabled() || event.button !== 0 || this.pointerId !== null) {
        return;
      }

      if (!host.pressStartsOnControl(event, element)) this.capture(element, event);

      this.pointerId = event.pointerId;
      this.armActivation(element, event);
      press(event);
      if (haptic) triggerHaptic();
    }, { signal });

    if (follow) {
      element.addEventListener('pointermove', (event) => {
        if (event.pointerId === this.pointerId) {
          host.moveAt(event.clientX, event.clientY);
        }
      }, { signal });
    }

    const endPress = (event: PointerEvent): void => {
      const id = this.pointerId;

      if (event.pointerId !== id) return;

      this.pointerId = null;
      this.finishActivation(event);
      if (element.hasPointerCapture(id)) element.releasePointerCapture(id);

      if (keysHold) {
        this.settle(event.type === 'pointerup');
      } else {
        this.release(event.type === 'pointerup');
      }
    };

    element.addEventListener('pointerup', endPress, { signal });
    element.addEventListener('pointercancel', endPress, { signal });
    element.addEventListener('lostpointercapture', endPress, { signal });
    element.addEventListener('pointerleave', endPress, { signal });

    // The target check leaves keys from slotted controls to them
    element.addEventListener('keydown', (event) => {
      if (disabled() || event.target !== element || !isPressKey(event) || (cancelable && event.defaultPrevented)) {
        return;
      }

      event.preventDefault();

      if (event.repeat) {
        return;
      }

      if (oneKey) {
        if (this.key) return;
        this.key = true;
      } else if (event.key === 'Enter') {
        this.enterHeld = true;
      } else if (this.spaceArmed) {
        return;
      } else {
        this.spaceArmed = true;
      }

      press(null);

      if (event.key === ' ') {
        this.spaceActivates = armed();
      } else if (armed()) {
        activate?.('Enter');
      }
    }, { signal });

    element.addEventListener('keyup', (event) => {
      const canceled = cancelable && event.defaultPrevented;

      if (cancelable) {
        if (event.target !== element || !isPressKey(event)) return;
        event.preventDefault();
      }

      if (oneKey && isPressKey(event)) {
        this.key = false;
      } else if (event.key === 'Enter' && this.enterHeld) {
        this.enterHeld = false;
      } else if (event.key === ' ' && this.spaceArmed) {
        this.spaceArmed = false;
      } else {
        return;
      }

      this.settle(true);

      if (event.key === ' ' && this.spaceActivates) {
        this.spaceActivates = false;
        if (!canceled) activate?.(' ');
      }
    }, { signal });

    element.addEventListener('blur', () => {
      if (oneKey || this.keyHeld) {
        this.keyHeld = false;
        this.settle(false);
      }
    }, { signal });
  }

}
