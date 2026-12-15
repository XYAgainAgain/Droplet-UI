import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-input",
  "group": "Forms",
  "summary": "A single-line text field on a soft-body surface: focus lifts and rings the membrane and each keystroke ripples the surface at the caret.",
  "description": "Wraps a real native <input> over the canvas-painted soft body, so keyboard, IME and assistive-technology behavior are native. Form-associated via ElementInternals, so it submits with a `name` like any built-in field. Caret ripples are measured in the input's own font and are direction-aware, landing under the caret in both LTR and RTL.",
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
      "name": "type",
      "type": "string",
      "default": "text"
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
      "name": "--droplet-input-padding-inline",
      "default": "20px (16px small, 24px large)",
      "description": "Inline padding of the text box."
    },
    {
      "name": "--droplet-input-font-size",
      "default": "16px (14.5px small, 17px large)",
      "description": "Font size of the field text."
    },
    {
      "name": "--droplet-input-radius",
      "default": "16px (14px small, 18px large)",
      "description": "Corner radius of the painted surface and of the forced-colors fallback ring. The painted radius is at most half the host height."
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
      "description": "Moves focus into / out of the field (host focus is delegated to the inner input); focus pops the membrane and shows the ring."
    },
    {
      "keys": "Printable keys, Backspace, Delete",
      "description": "Native text editing; each edit ripples the membrane at the caret, direction-aware in RTL."
    },
    {
      "keys": "Arrow keys / Home / End",
      "description": "Native caret movement inside the field, honoring the text direction."
    }
  ],
  "examples": [
    {
      "title": "Email field in a form",
      "code": "<form>\n  <droplet-input label=\"Email\" type=\"email\" name=\"email\" placeholder=\"you@example.com\"></droplet-input>\n</form>"
    },
    {
      "title": "Invite code without autofill",
      "code": "<droplet-input size=\"large\" label=\"Invite code\" placeholder=\"Invite code\" no-autofill></droplet-input>"
    },
    {
      "title": "RTL field (ripples follow the caret)",
      "code": "<div dir=\"rtl\">\n  <droplet-input label=\"שם מלא\" placeholder=\"שם מלא\"></droplet-input>\n</div>"
    }
  ]
};
