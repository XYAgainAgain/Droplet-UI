import { DropletElement } from '../../element/index.js';
import type { Shape }   from '../../element/index.js';
import { defineStrict, isLegacy, TAGS } from '../../registry/index.js';
import type { DefineOptions, DefineResult } from '../../registry/index.js';

import kbdStyles         from './kbd.css?inline';

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']);

// composedPath()[0] reaches past retargeting to the field inside droplet-input
function isTyping (event: KeyboardEvent): boolean {
  const target = event.composedPath()[0] as HTMLElement | undefined;

  if (!target || target.nodeType !== Node.ELEMENT_NODE) {
    return false;
  }

  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
    return true;
  }

  return target.tagName === 'INPUT' && !NON_TEXT_INPUTS.has((target as HTMLInputElement).type);
}

type Modifier = 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey';

// A Map, not an object, so "constructor+k" isn't a modifier
const MODIFIER_NAMES = new Map<string, Modifier>([
  ['control', 'ctrlKey'], ['ctrl', 'ctrlKey'], ['alt', 'altKey'], ['meta', 'metaKey'], ['shift', 'shiftKey'],
]);

const MODIFIER_KEYS: Record<Modifier, string> = { ctrlKey: 'Control', altKey: 'Alt', metaKey: 'Meta', shiftKey: 'Shift' };

interface Chord {
  key: string;
  modifiers: Set<Modifier>;
}

const CHORD_STEP = /^([a-z]+)\+(.+)$/i;

function parseChord (value: string): Chord {
  const modifiers = new Set<Modifier>();
  let key = value;

  for (let match = CHORD_STEP.exec(key); match; match = CHORD_STEP.exec(key)) {
    const modifier = MODIFIER_NAMES.get(match[1]?.toLowerCase() ?? '');

    if (!modifier) {
      break;
    }

    modifiers.add(modifier);
    key = match[2] ?? '';
  }

  return { key: key.toLowerCase(), modifiers };
}

// Ctrl, Alt, and Meta match exactly; Shift only when named. AltGr reports Ctrl+Alt on Windows.
function modifiersMatch (event: KeyboardEvent, chord: Chord): boolean {
  const altGraph = event.getModifierState?.('AltGraph') ?? false;

  for (const flag of ['ctrlKey', 'altKey', 'metaKey'] as const) {
    const held = event[flag] && !(altGraph && flag !== 'metaKey') && event.key !== MODIFIER_KEYS[flag];

    if (held !== chord.modifiers.has(flag)) {
      return false;
    }
  }

  return !chord.modifiers.has('shiftKey') || event.shiftKey;
}

function shortcutsOff (el: Element): boolean {
  let node: Element | null = el;

  while (node) {
    const value = node.getAttribute('data-droplet-shortcuts');

    if (value !== null) {
      return value.trim().toLowerCase() === 'off';
    }

    node = node.parentElement ?? (node.getRootNode() as Partial<ShadowRoot>).host ?? null;
  }

  return false;
}

/**
 * A tactile keyboard key. With `key="…"` it mirrors that physical key document-wide, and stays pressed while the key is held.
 *
 * The typing guard cannot see an editable control inside a closed shadow root. A component with one should set `data-droplet-shortcuts="off"` on its host while the user edits.
 *
 * @element droplet-kbd
 *
 * @slot - The key label (a letter, symbol, or icon).
 *
 * @attr {string} key - A `KeyboardEvent.key` value to mirror document-wide, with optional leading modifiers (`Meta+k`, `Control+Shift+p`). The keycap ignores the key while the user types in a field. It also ignores the key when Ctrl, Alt, or Meta is held and the value does not name that modifier. Inside a `data-droplet-shortcuts="off"` scope it ignores every key (WCAG 2.1.4).
 * @attr {boolean} decorative - Makes the key a visual hint only, with no role and no tab stop. It can then sit inside a button, and the button's accessible name still includes the key text.
 * @attr {"small"|"medium"|"large"} size - Keycap size.
 * @attrset physics
 * @attrset idle
 *
 * @fires click - When the keyboard activates a non-decorative keycap: Enter on keydown, Space on keyup.
 *
 * @csspart cap - The keycap surface.
 */
export class DropletKbd extends DropletElement implements EventListenerObject {

  static define (options?: DefineOptions): DefineResult {
    return defineKbd(options);
  }

  static override usesResolver = true;

  static override delegatesFocus = false;

  // Set when the default tabindex is ours, so decorative never strips an authored one
  ownsTabIndex = false;

  onDocumentKeyDown: ((event: KeyboardEvent) => void) | null = null;
  onDocumentKeyUp: ((event: KeyboardEvent) => void) | null = null;
  // Mirrors listenDoc in popover/index.ts
  mirrorDoc: Document | null = null;

  pointerPressed = false;
  mirrorPressed = false;
  spaceArmed = false;

  static get observedAttributes (): string[] {
    return ['key', 'decorative', 'tabindex', ...DropletElement.AXIS_ATTRIBUTES];
  }

  get decorative (): boolean {
    return this.hasAttribute('decorative');
  }

  set decorative (value: boolean) {
    this.toggleAttribute('decorative', Boolean(value));
  }

  override styles (): string {
    return kbdStyles;
  }

  override content (): string {
    return `<span class="cap" part="cap"><slot></slot></span>`;
  }

  override shape (width: number, height: number): Shape {
    return {
      width:  width - 2,
      height: height - 2,
      radius: Math.min(10, (height - 2) * 0.34),
    };
  }

  override onBuilt (): void {
    this.syncDecorative();
    this.trackFocus(this);

    this.addEventListener('pointerdown', this);
    this.addEventListener('pointerup', this);
    this.addEventListener('pointercancel', this);
    this.addEventListener('pointerleave', this);
    this.addEventListener('keydown', this);
    this.addEventListener('keyup', this);
    this.addEventListener('blur', this);

    this.armKeyMirror();
  }

  attributeChangedCallback (name: string): void {
    // Fires on every write, same value included, so library writes set ownsTabIndex after
    if (name === 'tabindex') {
      this.ownsTabIndex = false;
      return;
    }

    if (this.axisAttributeChanged(name)) {
      return;
    }

    if (!this.built) {
      return;
    }

    if (name === 'decorative') {
      this.syncDecorative();
    } else {
      this.armKeyMirror();
    }
  }

  override syncTabStops (): void {
    if (!this.decorative && !this.hasAttribute('tabindex')) {
      this.tabIndex     = 0;
      this.ownsTabIndex = true;
    }
  }

  syncDecorative (): void {
    const legacy = isLegacy(this);

    if (!this.decorative) {
      if (legacy || !this.hasAttribute('tabindex')) {
        this.tabIndex     = 0;
        this.ownsTabIndex = true;
      }

      this.setAttribute('role', 'button');
      return;
    }

    this.removeAttribute('role');

    if (legacy || (this.ownsTabIndex && this.getAttribute('tabindex') === '0')) {
      this.removeAttribute('tabindex');
    }

    this.ownsTabIndex = false;

    if (this.matches(':focus')) {
      this.blur();
    }
  }

  override connectedCallback (): void {
    super.connectedCallback();

    if (this.built) {
      this.armKeyMirror();
    }
  }

  armKeyMirror (): void {
    this.disarmKeyMirror();

    const value = this.getAttribute('key');

    if (!value || !this.isConnected) {
      return;
    }

    const chord = parseChord(value);

    // Chrome's autofill fires keydown as a plain Event with no key
    const matches = (event: KeyboardEvent): boolean => (
      typeof event.key === 'string' && event.key.toLowerCase() === chord.key
    );

    this.onDocumentKeyDown = (event) => {
      if (!matches(event) || event.repeat || !modifiersMatch(event, chord) || isTyping(event) || shortcutsOff(this)) {
        return;
      }

      this.mirrorPressed = true;
      this.press();
    };

    // Ungated, so a cap held as focus enters a field rises. A modifier keyup releases: macOS drops keyup under Meta.
    this.onDocumentKeyUp = (event) => {
      if (matches(event) || [...chord.modifiers].some((flag) => MODIFIER_KEYS[flag] === event.key)) {
        this.releaseMirror();
      }
    };

    this.mirrorDoc = this.ownerDocument;
    this.mirrorDoc.addEventListener('keydown', this.onDocumentKeyDown);
    this.mirrorDoc.addEventListener('keyup', this.onDocumentKeyUp);
  }

  // Releases first: a held key's keyup never arrives once the listeners are gone
  disarmKeyMirror (): void {
    this.releaseMirror(false);

    if (this.onDocumentKeyDown && this.onDocumentKeyUp) {
      this.mirrorDoc?.removeEventListener('keydown', this.onDocumentKeyDown);
      this.mirrorDoc?.removeEventListener('keyup', this.onDocumentKeyUp);
      this.onDocumentKeyDown = null;
      this.onDocumentKeyUp = null;
      this.mirrorDoc = null;
    }
  }

  handleEvent (event: Event): void {
    switch (event.type) {
      case 'pointerdown': {
        const pointer = event as PointerEvent;
        try {
          this.setPointerCapture(pointer.pointerId);
        } catch {
          // Pointer gone
        }
        this.pointerPressed = true;
        this.press(pointer.clientX, pointer.clientY);
        break;
      }

      case 'pointerup':
      case 'pointercancel':
      case 'pointerleave':
        this.pointerPressed = false;
        this.release(event.type === 'pointerup');
        break;

      case 'keydown': {
        const keyEvent = event as KeyboardEvent;
        // Keys from a slotted control are left to that control
        if ((keyEvent.key !== 'Enter' && keyEvent.key !== ' ') || keyEvent.target !== this || keyEvent.defaultPrevented) {
          return;
        }

        keyEvent.preventDefault();

        if (this.keyboardActive || keyEvent.repeat) {
          return;
        }
        this.keyboardActive = true;
        this.press();

        if (!this.decorative) {
          if (keyEvent.key === 'Enter') {
            this.click();
          } else {
            this.spaceArmed = true;
          }
        }
        break;
      }

      case 'keyup': {
        const keyEvent = event as KeyboardEvent;
        if ((keyEvent.key !== 'Enter' && keyEvent.key !== ' ') || keyEvent.target !== this) {
          return;
        }
        const canceled = keyEvent.defaultPrevented;

        keyEvent.preventDefault();
        this.keyboardActive = false;
        this.release();

        if (keyEvent.key === ' ' && this.spaceArmed) {
          this.spaceArmed = false;

          if (!canceled) {
            this.click();
          }
        }
        break;
      }

      case 'blur':
        this.keyboardActive = false;
        this.spaceArmed = false;
        this.release(false);
        break;
    }
  }

  press (clientX?: number, clientY?: number): void {
    this.classList.add('pressed');

    if (clientX != null && clientY != null) {
      this.pressAt(clientX, clientY, 1);
    } else {
      this.centerPulse(0.9);
    }
  }

  releaseMirror (hold = true): void {
    if (this.mirrorPressed) {
      this.mirrorPressed = false;
      this.release(hold);
    }
  }

  /* hold is false for a cancel, a leave, a blur, or a teardown, which drop the dent at once */
  release (hold = true): void {
    if (this.pointerPressed || this.keyboardActive || this.mirrorPressed || !this.classList.contains('pressed')) {
      return;
    }

    this.classList.remove('pressed');
    this.releaseBody(hold);
  }

  // A detached cap never hears its pending pointerup or keyup
  override disconnectedCallback (): void {
    this.pointerPressed = false;
    this.keyboardActive = false;
    this.spaceArmed = false;
    this.disarmKeyMirror();
    this.release(false);

    super.disconnectedCallback();
  }

}

export function defineKbd (options: DefineOptions = {}): DefineResult {
  return defineStrict([[TAGS.kbd, DropletKbd]], options);
}

declare global {
  interface HTMLElementTagNameMap {
    'droplet-kbd': DropletKbd;
  }
}
