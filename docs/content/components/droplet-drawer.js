import { GLASS_ROWS, RENDERING_EVENT, PANEL_COLOR, FLOATING_QUALITY, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-drawer",
  "group": "Overlays",
  "summary": "A floating slide-in sheet with a springy overshoot, from the inline-end, inline-start, or bottom.",
  "description": "side accepts logical end (default) / start — which mirror in RTL — plus physical right / left / bottom. Same modal plumbing as the dialog: portal, scroll lock, inert background, focus restore.",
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
      "name": "side",
      "type": "\"end\" | \"start\" | \"right\" | \"left\" | \"bottom\"",
      "default": "end"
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
      "signature": "focus(options?)"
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
      "name": "--droplet-drawer-radius",
      "default": "24px",
      "description": "Sheet corner radius."
    },
    {
      "name": "--droplet-drawer-padding",
      "default": "22px",
      "description": "Sheet padding."
    }
  ],
  "keyboard": [
    {
      "keys": "Escape",
      "description": "Closes the topmost open modal; with a popover open inside it, Escape closes the popover first."
    }
  ],
  "examples": [
    {
      "code": "<droplet-button size=\"small\" onclick=\"this.nextElementSibling.open = true\">Open drawer</droplet-button>\n<droplet-drawer label=\"Navigation\">\n  <h3>Drawer</h3>\n  <p>I float in from the inline-end.</p>\n</droplet-drawer>"
    }
  ]
};
