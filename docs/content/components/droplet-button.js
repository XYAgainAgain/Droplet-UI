import { GLASS_ROWS, RENDERING_EVENT, LINK_ROWS, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-button",
  "group": "Actions",
  "summary": "A capsule-shaped soft-body button with a real native <button> inside for keyboard and screen-reader support.",
  "description": "The soft-body membrane is painted on a canvas behind a shadow-DOM <button>, so activation, focus and ARIA semantics are fully native. Pointer presses dent the membrane under the finger and follow it; Enter/Space squish it from the center. click events bubble out composed and type=\"submit\"/\"reset\" drive the owner <form> (the nearest ancestor, or the one named by form=), submitting with this button's name, value, and form* overrides. The host is form-associated, so :disabled matches it and a disabled <fieldset> disables it.",
  "attributes": [
    ...LINK_ROWS,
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
      "name": "variant",
      "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
      "default": "theme accent (azure when uncustomized)"
    },
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\" (accepts \"sm\" | \"md\" | \"lg\", canonicalized on connect)",
      "default": "medium"
    },
    {
      "name": "type",
      "type": "\"button\" | \"submit\" | \"reset\"",
      "default": "button"
    },
    {
      "name": "shape",
      "type": "\"pill\" | \"square\"",
      "default": "pill"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "click",
      "detail": "None — a native PointerEvent/MouseEvent, not a CustomEvent."
    }
  ],
  "properties": [
    RENDERING_TIER,
    {
      "name": "button",
      "type": "HTMLButtonElement"
    }
  ],
  "methods": [
    {
      "signature": "focus(options?: FocusOptions): void"
    },
    {
      "signature": "ripple(at?, strength?)"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-button-height",
      "default": "62px (42px small, 72px large)",
      "description": "Height of the inner button."
    },
    {
      "name": "--droplet-button-radius",
      "default": "999px (pill); shape=\"square\" is 0.32 x height",
      "description": "Corner radius of the painted surface (a plain-px value overrides the shape)."
    },
    {
      "name": "--droplet-button-min-width",
      "default": "168px (42px small, 200px large)",
      "description": "Minimum width of the inner button."
    },
    {
      "name": "--droplet-button-padding-inline",
      "default": "30px (16px small, 38px large)",
      "description": "Logical horizontal padding of the inner button."
    },
    {
      "name": "--droplet-button-font-size",
      "default": "16px (14px small, 18px large)",
      "description": "Label font size."
    },
    {
      "name": "--droplet-button-gap",
      "default": "9px",
      "description": "Flex gap between slotted icon and label content."
    },
    {
      "name": "--droplet-fill",
      "default": "var(--droplet-color-background-accent, #0077CC)",
      "description": "Consumed shared token: the membrane fill color, set by the variant attribute; override to tint a single button."
    },
    {
      "name": "--droplet-label",
      "default": "var(--droplet-color-foreground-on-accent, #FFFFFF)",
      "description": "Consumed shared token: the label text color paired with the fill by the variant attribute."
    },
    {
      "name": "--droplet-ring",
      "default": "var(--droplet-fill, var(--droplet-color-border-focus, #0077CC))",
      "description": "Consumed shared token: the canvas-painted focus-ring color; defaults to the fill so the ring matches the button."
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
      "description": "Moves focus to / away from the button (host focus is delegated to the inner native button; a wobbling ring is painted on the canvas when focus is keyboard-visible)."
    },
    {
      "keys": "Enter / Space",
      "description": "Press-and-hold squishes the membrane from the center with a haptic tick; releasing lets it spring back and fires click (native button activation)."
    }
  ],
  "examples": [
    {
      "title": "Basic buttons",
      "code": "<droplet-button>Create account</droplet-button>\n<droplet-button variant=\"rose\" size=\"small\">Delete</droplet-button>\n<droplet-button variant=\"platinum\" size=\"large\" disabled>Unavailable</droplet-button>"
    },
    {
      "title": "Driving a form",
      "code": "<form onsubmit=\"event.preventDefault(); this.querySelector('output').value = 'Submitted!'\">\n  <droplet-input name=\"email\" type=\"email\" label=\"Email\" placeholder=\"you@example.com\"></droplet-input>\n  <droplet-button type=\"submit\" variant=\"mint\">Save</droplet-button>\n  <droplet-button type=\"reset\" variant=\"platinum\">Reset</droplet-button>\n  <output></output>\n</form>"
    },
    {
      "title": "Full-width block button",
      "code": "<div style=\"max-width: 360px\">\n  <droplet-button block size=\"large\">Continue</droplet-button>\n</div>"
    }
  ]
};
