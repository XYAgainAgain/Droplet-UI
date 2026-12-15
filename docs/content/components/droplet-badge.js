import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-badge",
  "group": "Feedback",
  "summary": "A small soft-body badge, tag, or status pill that pops whenever its text changes.",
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
      "default": "theme accent"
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
  "properties": [RENDERING_TIER],
  "methods": [
    {
      "signature": "ripple(at?, strength?)"
    }
  ],
  "events": [RENDERING_EVENT],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-fill",
      "description": "Pill fill (set by variant)."
    },
    {
      "name": "--droplet-label",
      "description": "Text color (set by variant)."
    },
    {
      "name": "--droplet-badge-radius",
      "default": "999px (pill); 8px for shape=\"square\"",
      "description": "Corner radius of the painted pill (a plain-px value overrides the shape)."
    },
    {
      "name": "--droplet-ring-alpha",
      "default": "0.5",
      "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
    }
  ],
  "keyboard": [],
  "examples": [
    {
      "code": "<droplet-badge variant=\"rose\" live>3</droplet-badge>\n<droplet-badge variant=\"mint\">Live</droplet-badge>"
    }
  ]
};
