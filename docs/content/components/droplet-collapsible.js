import { GLASS_ROWS, RENDERING_EVENT, PANEL_COLOR, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-collapsible",
  "group": "Surfaces",
  "summary": "A bouncy disclosure section: a header button springs its panel open and closed.",
  "description": "Proper disclosure semantics (aria-expanded, aria-controls, a named region) and exactly one `toggle` event per real state change. The chevron mirrors in RTL.",
  "attributes": [
    PANEL_COLOR,
    ...GLASS_ROWS,
    {
      "name": "quality",
      "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
      "default": "medium, or the nearest data-droplet-quality scope"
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
      "name": "open",
      "type": "boolean"
    }
  ],
  "methods": [
    {
      "signature": "toggle(force?)"
    },
    {
      "signature": "focus(options?)"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "toggle",
      "detail": "-"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-collapsible-padding-block",
      "default": "13px",
      "description": "Header vertical padding."
    },
    {
      "name": "--droplet-collapsible-padding-inline",
      "default": "14px",
      "description": "Header horizontal padding."
    },
    {
      "name": "--droplet-collapsible-radius",
      "default": "12px",
      "description": "Header corner radius."
    }
  ],
  "keyboard": [
    {
      "keys": "Enter / Space",
      "description": "Toggles the section."
    }
  ],
  "examples": [
    {
      "code": "<droplet-collapsible open>\n  <span slot=\"header\">What moves?</span>\n  The surface, not the text.\n</droplet-collapsible>"
    }
  ]
};
