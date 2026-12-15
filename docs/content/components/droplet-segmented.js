import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-segmented",
  "group": "Forms",
  "summary": "A capsule track of mutually exclusive options with a soft-body pill that slides, leans and stretches between segments.",
  "description": "Form-associated; presented as a radiogroup by default, or as a real tablist with roles=\"tablist\" (this is how <droplet-tabs> uses it). Options are declarative <droplet-segment> children and can change at any time.",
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
      "name": "roles",
      "type": "\"radiogroup\" | \"tablist\"",
      "default": "radiogroup"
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
      "type": "string"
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
      "detail": "{ value }"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-track",
      "description": "Track fill behind the pill (defaults through the platinum token)."
    },
    {
      "name": "--droplet-pill",
      "description": "The sliding pill fill (defaults through the accent token)."
    },
    {
      "name": "--droplet-label",
      "description": "Resting segment label color."
    },
    {
      "name": "--droplet-label-on",
      "description": "Active segment label color."
    },
    {
      "name": "--droplet-segmented-font-size",
      "default": "14.5px",
      "description": "Segment label size (scales with size)."
    },
    {
      "name": "--droplet-segmented-min-width",
      "description": "Minimum width of each segment."
    },
    {
      "name": "--droplet-segmented-gap",
      "description": "Gap between a segment's icon and label."
    },
    {
      "name": "--droplet-segmented-padding",
      "description": "Padding around the track."
    },
    {
      "name": "--droplet-segmented-padding-inline",
      "description": "Segment horizontal padding."
    },
    {
      "name": "--droplet-ring-alpha",
      "default": "0.5",
      "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
    }
  ],
  "keyboard": [
    {
      "keys": "Arrow keys",
      "description": "Move the selection (horizontal arrows follow reading direction; wraps, skips disabled segments)."
    },
    {
      "keys": "Home / End",
      "description": "Jump to the first / last enabled segment."
    }
  ],
  "examples": [
    {
      "title": "Time range picker",
      "code": "<droplet-segmented value=\"week\">\n  <droplet-segment value=\"day\">Day</droplet-segment>\n  <droplet-segment value=\"week\">Week</droplet-segment>\n  <droplet-segment value=\"month\">Month</droplet-segment>\n</droplet-segmented>"
    }
  ]
};
