import { GLASS_ROWS, RENDERING_EVENT, PANEL_COLOR, FLOATING_QUALITY, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-popover",
  "group": "Overlays",
  "summary": "A click-triggered floating panel: non-modal, anchored to its trigger, dismissed by Escape or clicking outside.",
  "description": "On open, focus moves to the first focusable control in the content, or to the panel. On close, focus returns to the trigger, except when the trigger scrolled out of view. The trigger is resolved live from its slot, so swapping it never leaves a stale reference.",
  "attributes": [
    FLOATING_QUALITY,
    PANEL_COLOR,
    ...GLASS_ROWS,
    {
      "name": "intensity",
      "type": "number (0–1)",
      "default": "unset (as 0.5)"
    },
    {
      "name": "placement",
      "type": "\"top\" | \"bottom\" | \"left\" | \"right\" | \"start\" | \"end\"",
      "default": "bottom"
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
      "name": "trigger",
      "type": "Element"
    }
  ],
  "methods": [
    {
      "signature": "open()"
    },
    {
      "signature": "close()"
    },
    {
      "signature": "toggle()"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "open",
      "detail": "-"
    },
    {
      "name": "close",
      "detail": "-"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-popover-min-width",
      "default": "180px",
      "description": "Panel minimum width."
    },
    {
      "name": "--droplet-popover-radius",
      "default": "16px",
      "description": "Panel corner radius."
    }
  ],
  "keyboard": [
    {
      "keys": "Escape",
      "description": "Closes the panel (ignored while a modal covers it)."
    }
  ],
  "examples": [
    {
      "code": "<droplet-popover placement=\"bottom\" label=\"Options\">\n  <droplet-button slot=\"trigger\" size=\"small\">Options</droplet-button>\n  <div slot=\"content\">Anything can live here.</div>\n</droplet-popover>"
    }
  ]
};
