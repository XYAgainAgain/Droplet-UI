import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-textarea",
  "group": "Forms",
  "summary": "A multi-line text field on a soft-body surface that auto-grows between a min and max height while the membrane follows, rippling at the caret as you type.",
  "description": "Wraps a real native <textarea> over the canvas-painted soft body. The control auto-sizes to its content (capped by --droplet-textarea-max-height) and a private ResizeObserver keeps the physics shape in sync. Caret position is measured with a hidden layout mirror that replicates font, width, padding, wrapping and direction, so the ripple lands on the caret even across wrapped lines and in RTL. Form-associated via ElementInternals.",
  "attributes": [
    {
      "name": "feel",
      "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
      "default": "gel, or the nearest data-droplet-feel scope"
    },
    {
      "name": "quality",
      "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
      "default": "medium, or the nearest data-droplet-quality scope"
    },
    ...GLASS_ROWS,
    {
      "name": "softness",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "bounce",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "viscosity",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "spread",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "depth",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "intensity",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "idle",
      "type": "\"none\"",
      "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)"
    },
    {
      "name": "value",
      "type": "string",
      "default": "\"\""
    },
    {
      "name": "disabled",
      "type": "boolean",
      "default": "false"
    },
    {
      "name": "readonly",
      "type": "boolean",
      "default": "false"
    },
    {
      "name": "no-autofill",
      "type": "boolean",
      "default": "false"
    },
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "medium"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "input",
      "detail": "null"
    },
    {
      "name": "change",
      "detail": "null"
    }
  ],
  "slots": [],
  "properties": [
    RENDERING_TIER,
    {
      "name": "value",
      "type": "string"
    }
  ],
  "methods": [
    {
      "signature": "focus(options?: FocusOptions)"
    },
    {
      "signature": "ripple(at?, strength?)"
    }
  ],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-textarea-padding-inline",
      "default": "20px (16px small, 24px large)",
      "description": "Inline padding of the text box."
    },
    {
      "name": "--droplet-textarea-padding-block",
      "default": "16px (13px small, 18px large)",
      "description": "Block padding of the text box."
    },
    {
      "name": "--droplet-textarea-font-size",
      "default": "15.5px (14px small, 16.5px large)",
      "description": "Font size of the field text."
    },
    {
      "name": "--droplet-textarea-radius",
      "default": "18px (15px small, 20px large)",
      "description": "Corner radius of the forced-colors fallback ring (the canvas shape radius is derived from the height)."
    },
    {
      "name": "--droplet-textarea-min-height",
      "default": "96px (76px small, 124px large)",
      "description": "Minimum control height before auto-growing."
    },
    {
      "name": "--droplet-textarea-max-height",
      "default": "240px (200px small, 300px large)",
      "description": "Height cap; past it the content scrolls instead of growing."
    },
    {
      "name": "--droplet-fill",
      "default": "var(--droplet-color-background-muted, #F4F5F7)",
      "description": "Resting surface fill read by the canvas at paint time; flips with the theme. Focus paints var(--droplet-color-background-surface), disabled paints var(--droplet-color-background-neutral)."
    },
    {
      "name": "--droplet-label",
      "default": "var(--droplet-color-foreground-default, #1F2430)",
      "description": "Text color of the field. Placeholder uses var(--droplet-color-foreground-muted)."
    },
    {
      "name": "--droplet-accent",
      "default": "var(--droplet-color-background-accent, #0077CC)",
      "description": "Focused border and ring hue; retint per subtree via <droplet-theme accent>."
    },
    {
      "name": "--droplet-ring",
      "default": "var(--droplet-accent, var(--droplet-color-border-focus, #0077CC))",
      "description": "Focus ring color painted on the canvas (softened with color-mix)."
    },
    {
      "name": "--droplet-ring-alpha",
      "default": "0.5",
      "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
    }
  ],
  "keyboard": [
    {
      "keys": "Tab / Shift+Tab",
      "description": "Moves focus into / out of the field (host focus is delegated to the inner textarea); focus pops the membrane and shows the ring."
    },
    {
      "keys": "Printable keys, Enter, Backspace, Delete",
      "description": "Native multi-line editing; each edit re-fits the height and ripples the membrane at the caret, wrap- and RTL-aware."
    },
    {
      "keys": "Arrow keys / Home / End / PageUp / PageDown",
      "description": "Native caret movement and scrolling inside the field, honoring the text direction."
    }
  ],
  "examples": [
    {
      "title": "Auto-growing notes field",
      "code": "<droplet-textarea label=\"Notes\" placeholder=\"Notes\" rows=\"4\"></droplet-textarea>"
    },
    {
      "title": "Capped height with a custom max",
      "code": "<droplet-textarea size=\"large\" label=\"Feedback\" name=\"feedback\" no-autofill\n  style=\"--droplet-textarea-max-height: 220px\"></droplet-textarea>"
    },
    {
      "title": "RTL textarea (caret ripple mirrors)",
      "code": "<div dir=\"rtl\">\n  <droplet-textarea label=\"הערות\" placeholder=\"הערות\" rows=\"3\"></droplet-textarea>\n</div>"
    }
  ]
};
