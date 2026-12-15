import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-card",
  "group": "Surfaces",
  "summary": "A soft-body surface container; add `squish` to make it press in like a soft cushion and act as a button.",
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
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "medium"
    }
  ],
  "properties": [RENDERING_TIER],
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
      "name": "click",
      "detail": "-"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-fill",
      "description": "Card surface (defaults through the surface token)."
    },
    {
      "name": "--droplet-radius",
      "default": "22px",
      "description": "Corner radius (also shapes the membrane)."
    },
    {
      "name": "--droplet-card-padding-block",
      "default": "22px",
      "description": "Vertical padding."
    },
    {
      "name": "--droplet-card-padding-inline",
      "default": "24px",
      "description": "Horizontal padding."
    },
    {
      "name": "--droplet-ring-alpha",
      "default": "0.5",
      "description": "Opacity of a squish card's canvas focus ring, 0–1 or a percentage; inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, the same legacy-first read every token uses."
    }
  ],
  "keyboard": [
    {
      "keys": "Enter / Space",
      "description": "Squish mode: the surface squishes while a key is held; Enter activates on keydown and Space on keyup."
    }
  ],
  "examples": [
    {
      "code": "<droplet-card style=\"max-width: 360px\"><h3>Title</h3><p>Cards keep their soft body under the content.</p></droplet-card>"
    },
    {
      "title": "Pressable",
      "code": "<droplet-card squish style=\"max-width: 240px\">Tap me</droplet-card>"
    }
  ]
};
