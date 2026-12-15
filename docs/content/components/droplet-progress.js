import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-progress",
  "group": "Feedback",
  "summary": "A progress bar with a soft-body fill whose leading edge wobbles as it advances; indeterminate mode sends a blob bouncing wall to wall.",
  "description": "Proper progressbar ARIA (valuemin/max/now, valuetext while indeterminate). The fill grows from the inline-start edge, so it mirrors on RTL pages. Reduced motion swaps the traveling blob for a calm static one.",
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
      "type": "number",
      "default": "0"
    },
    {
      "name": "max",
      "type": "number",
      "default": "100"
    },
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "medium"
    }
  ],
  "properties": [
    RENDERING_TIER,
    {
      "name": "value",
      "type": "number"
    },
    {
      "name": "indeterminate",
      "type": "boolean"
    }
  ],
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
      "name": "--droplet-track",
      "description": "Track base color (defaults through the platinum token)."
    },
    {
      "name": "--droplet-accent",
      "description": "Fill color (defaults through the accent token)."
    }
  ],
  "keyboard": [],
  "examples": [
    {
      "code": "<droplet-progress value=\"60\"></droplet-progress>\n<droplet-progress indeterminate variant=\"mint\"></droplet-progress>"
    }
  ]
};
