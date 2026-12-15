import { GLASS_ROWS, RENDERING_EVENT, LINK_ROWS, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-icon-button",
  "group": "Actions",
  "summary": "A compact square or round soft-body button sized for a single icon, named for screen readers via its label attribute.",
  "description": "A real <button> in the shadow DOM carries keyboard and ARIA semantics while the membrane is painted behind it. shape=\"circle\" reshapes the membrane into a full circle (radius = size / 2) in place — the box size is unchanged, so the canvas never flickers. Give every icon-only button a label so assistive technology has an accessible name.",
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
      "name": "shape",
      "type": "\"circle\" | \"square\"",
      "default": "square (rounded, radius = 0.32 × size)"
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
      "name": "--droplet-icon-button-size",
      "default": "48px (40px small, 56px large)",
      "description": "Width and height of the inner square button."
    },
    {
      "name": "--droplet-icon-button-radius",
      "default": "16px (13px small, 18px large)",
      "description": "Corner radius of the inner button and its forced-colors focus outline."
    },
    {
      "name": "--droplet-icon-button-font-size",
      "default": "18px (16px small, 20px large)",
      "description": "Font size for text/emoji icons."
    },
    {
      "name": "--droplet-icon-button-icon-size",
      "default": "20px (18px small, 23px large)",
      "description": "Width and height applied to a slotted <svg> icon."
    },
    {
      "name": "--droplet-fill",
      "default": "var(--droplet-color-background-accent, #0077CC)",
      "description": "Consumed shared token: the membrane fill color, set by the variant attribute."
    },
    {
      "name": "--droplet-label",
      "default": "var(--droplet-color-foreground-on-accent, #FFFFFF)",
      "description": "Consumed shared token: the icon/glyph color paired with the fill by the variant attribute."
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
      "title": "Icon buttons with the built-in Fluent icons",
      "code": "<droplet-icon-button id=\"search\" label=\"Search\"></droplet-icon-button>\n<droplet-icon-button id=\"favorite\" label=\"Favorite\" variant=\"rose\"></droplet-icon-button>\n<droplet-icon-button id=\"settings\" label=\"Settings\" variant=\"graphite\" size=\"large\"></droplet-icon-button>\n\n<script type=\"module\">\n  import { dropletIcon } from './package.js';\n\n  search.innerHTML   = dropletIcon('search');\n  favorite.innerHTML = dropletIcon('heart');\n  settings.innerHTML = dropletIcon('settings');\n</script>"
    },
    {
      "title": "Circle shape",
      "code": "<droplet-icon-button id=\"close\" label=\"Close\" shape=\"circle\" variant=\"platinum\"></droplet-icon-button>\n\n<script type=\"module\">\n  import { dropletIcon } from './package.js';\n\n  close.innerHTML = dropletIcon('dismiss', { size: 16 });\n</script>"
    },
    {
      "title": "Any inline SVG works as the icon",
      "code": "<droplet-icon-button label=\"Custom\">\n  <svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" fill=\"currentColor\" aria-hidden=\"true\">\n    <path d=\"…\" />\n  </svg>\n</droplet-icon-button>"
    }
  ]
};
