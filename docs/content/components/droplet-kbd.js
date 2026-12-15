import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-kbd",
  "group": "Surfaces",
  "summary": "A soft-body keyboard key: poke it, or bind it to a real key so it depresses whenever that key is held.",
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
      "signature": "ripple(at?, strength?)"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "click",
      "detail": "None — a native MouseEvent, not a CustomEvent."
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-fill",
      "description": "Cap fill (platinum token)."
    },
    {
      "name": "--droplet-label",
      "description": "Legend color."
    },
    {
      "name": "--droplet-ring-alpha",
      "default": "0.5",
      "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
    }
  ],
  "keyboard": [
    {
      "keys": "Enter / Space",
      "description": "Depresses the focused cap."
    },
    {
      "keys": "(bound key)",
      "description": "With key=\"…\", holding that key anywhere presses the cap. Put data-droplet-shortcuts=\"off\" on any ancestor (the closest one wins) to silence it (WCAG 2.1.4)."
    }
  ],
  "examples": [
    {
      "code": "<droplet-kbd key=\"Meta\">⌘</droplet-kbd><droplet-kbd key=\"Meta+k\">K</droplet-kbd>"
    }
  ]
};
