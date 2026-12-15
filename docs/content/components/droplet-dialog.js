import { GLASS_ROWS, RENDERING_EVENT, PANEL_COLOR, FLOATING_QUALITY, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-dialog",
  "group": "Overlays",
  "summary": "A modal dialog that springs in with a jello pop, locks the page and returns focus on close.",
  "description": "While open it portals itself to <body>, freezes background scroll, inerts everything behind it (a true focus trap for keyboard and screen readers) and restores it all on close — even if removed mid-open. Modals stack: one opened from another is the only live one, and closing it restores the one beneath. Named by its label attribute or its first heading.",
  "attributes": [
    FLOATING_QUALITY,
    PANEL_COLOR,
    ...GLASS_ROWS,
    {
      "name": "intensity",
      "type": "number (0–1)",
      "default": "unset (as 0.5)"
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
      "signature": "showModal()"
    },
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
      "name": "--droplet-dialog-radius",
      "default": "24px",
      "description": "Surface corner radius."
    },
    {
      "name": "--droplet-dialog-padding",
      "default": "26px",
      "description": "Surface padding."
    },
    {
      "name": "--droplet-dialog-width",
      "default": "min(460px, 100%)",
      "description": "Surface width."
    }
  ],
  "keyboard": [
    {
      "keys": "Escape",
      "description": "Closes the topmost open modal; with a popover open inside it, Escape closes the popover first."
    },
    {
      "keys": "Tab",
      "description": "Cycles inside the dialog only (everything behind is inert)."
    }
  ],
  "examples": [
    {
      "code": "<droplet-button size=\"small\" onclick=\"this.nextElementSibling.open = true\">Open dialog</droplet-button>\n<droplet-dialog label=\"Example\">\n  <h2>Hello</h2>\n  <p>Escape, the ✕, or the backdrop closes me.</p>\n</droplet-dialog>"
    }
  ]
};
