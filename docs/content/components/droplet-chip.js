import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-chip",
  "group": "Surfaces",
  "summary": "A small soft-body capsule: static label, toggleable filter, or removable tag.",
  "description": "Selecting bulges the membrane out and crossfades the fill toward the accent; removing fires a cancelable `remove` event, then collapses the chip's width so neighbors slide in organically.",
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
      "name": "variant",
      "type": "palette name",
      "default": "accent"
    },
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "medium"
    },
    {
      "name": "shape",
      "type": "\"pill\" | \"square\"",
      "default": "pill"
    }
  ],
  "properties": [
    RENDERING_TIER,
    {
      "name": "selected",
      "type": "boolean"
    }
  ],
  "methods": [
    {
      "signature": "focus(options?)"
    },
    {
      "signature": "ripple(at?, strength?)"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "change",
      "detail": "-"
    },
    {
      "name": "remove",
      "detail": "-"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-fill",
      "description": "Resting fill (platinum token)."
    },
    {
      "name": "--droplet-on",
      "description": "Selected fill (accent token, or the variant hue)."
    },
    {
      "name": "--droplet-label",
      "description": "Resting label color."
    },
    {
      "name": "--droplet-label-on",
      "description": "Selected label color."
    },
    {
      "name": "--droplet-chip-radius",
      "default": "999px (pill); 9-13px for shape=\"square\"",
      "description": "Corner radius of the painted chip (a plain-px value overrides the shape)."
    },
    {
      "name": "--droplet-ring-alpha",
      "default": "0.5",
      "description": "Opacity of a selected chip's canvas focus ring, 0–1 or a percentage (an unselected chip's ring stays opaque for 3:1 contrast); inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, the same legacy-first read every token uses."
    }
  ],
  "keyboard": [
    {
      "keys": "Enter / Space",
      "description": "Toggles a selectable chip."
    }
  ],
  "examples": [
    {
      "code": "<droplet-chip>Design</droplet-chip>\n<droplet-chip selectable selected variant=\"mint\">Filter</droplet-chip>\n<droplet-chip removable>Dismiss me</droplet-chip>"
    }
  ]
};
