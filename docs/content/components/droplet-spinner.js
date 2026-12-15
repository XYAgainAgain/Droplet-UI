import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-spinner",
  "group": "Feedback",
  "summary": "Loading indicators with a soft-body soul: a gooey blob gliding between three dots, or a living blob that morphs and spins.",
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
      "default": "unset (the feel decides; a liquid, plasma, or gas blob ripples at rest, dots never do)"
    },
    {
      "name": "type",
      "type": "\"blob\" | \"dots\"",
      "default": "dots"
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
      "name": "label",
      "type": "string",
      "default": "Loading"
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
      "description": "Blob / dots fill (set by variant)."
    }
  ],
  "keyboard": [],
  "examples": [
    {
      "code": "<droplet-spinner></droplet-spinner>\n<droplet-spinner type=\"blob\" variant=\"mint\"></droplet-spinner>"
    }
  ]
};
