import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-alert",
  "group": "Feedback",
  "summary": "A callout banner on a soft-body surface with four tones and an optional dismiss button.",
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
      "name": "tone",
      "type": "\"info\" | \"success\" | \"warning\" | \"danger\"",
      "default": "info"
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
      "signature": "shake()"
    },
    {
      "signature": "dismiss()"
    },
    {
      "signature": "ripple(at?, strength?)"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "dismiss",
      "detail": "-"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--tone",
      "description": "The tone hue (set by the tone attribute)."
    },
    {
      "name": "--droplet-fill",
      "description": "Banner surface (defaults through the surface token)."
    },
    {
      "name": "--droplet-alert-radius",
      "default": "16px",
      "description": "Corner radius (also shapes the membrane)."
    },
    {
      "name": "--droplet-alert-border",
      "description": "Edge color, a stronger wash of the tone by default."
    },
    {
      "name": "--droplet-alert-icon",
      "default": "22px",
      "description": "Tone icon size."
    },
    {
      "name": "--droplet-alert-close",
      "default": "24px",
      "description": "Dismiss button size."
    },
    {
      "name": "--droplet-alert-gap",
      "default": "12px",
      "description": "Gap between icon, body and dismiss."
    },
    {
      "name": "--droplet-alert-padding-block",
      "default": "15px",
      "description": "Vertical padding."
    },
    {
      "name": "--droplet-alert-padding-inline",
      "default": "16px",
      "description": "Horizontal padding."
    }
  ],
  "keyboard": [
    {
      "keys": "Tab",
      "description": "Reaches the dismiss button when dismissible."
    }
  ],
  "examples": [
    {
      "code": "<droplet-alert tone=\"success\"><strong>Saved!</strong> Your changes are live.</droplet-alert>\n<droplet-alert tone=\"danger\" dismissible>Something broke.</droplet-alert>"
    }
  ]
};
