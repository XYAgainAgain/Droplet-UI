import { GLASS_ROWS, RENDERING_EVENT, PANEL_COLOR, FLOATING_QUALITY, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-menu",
  "group": "Overlays",
  "summary": "A dropdown action menu with roving focus and declarative light-DOM items.",
  "description": "Items are <droplet-menu-item> children, re-read on every open so dynamic additions always appear. Focus roves between rows (arrows wrap and skip disabled items); Escape or Tab closes and returns focus to the trigger.",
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
      "name": "select",
      "detail": "{ value, item }"
    },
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
      "name": "--droplet-menu-min-width",
      "default": "190px",
      "description": "Menu minimum width."
    },
    {
      "name": "--droplet-menu-item-height",
      "default": "40px",
      "description": "Row height."
    },
    {
      "name": "--droplet-menu-radius",
      "default": "15px",
      "description": "Panel corner radius."
    },
    {
      "name": "--droplet-menu-padding",
      "default": "7px",
      "description": "Padding around the row list."
    },
    {
      "name": "--droplet-menu-font-size",
      "default": "14.5px",
      "description": "Row text size."
    },
    {
      "name": "--droplet-menu-item-padding-inline",
      "default": "12px",
      "description": "Row horizontal padding."
    },
    {
      "name": "--droplet-menu-item-radius",
      "default": "10px",
      "description": "Row corner radius."
    }
  ],
  "keyboard": [
    {
      "keys": "Arrow Up / Down",
      "description": "Rove between items (wraps, skips disabled)."
    },
    {
      "keys": "Home / End",
      "description": "First / last enabled item."
    },
    {
      "keys": "Enter / Space",
      "description": "Picks the focused item."
    },
    {
      "keys": "Escape / Tab",
      "description": "Closes and returns focus to the trigger."
    }
  ],
  "examples": [
    {
      "code": "<droplet-menu>\n  <droplet-button slot=\"trigger\" size=\"small\">Actions</droplet-button>\n  <droplet-menu-item value=\"edit\">Edit</droplet-menu-item>\n  <droplet-menu-item value=\"duplicate\">Duplicate</droplet-menu-item>\n  <droplet-menu-item value=\"delete\" danger>Delete</droplet-menu-item>\n</droplet-menu>"
    }
  ]
};
