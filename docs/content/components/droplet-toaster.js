import { GLASS_ROWS, RENDERING_EVENT, PANEL_COLOR, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-toaster",
  "group": "Feedback",
  "summary": "Bubbly toast notifications that pop in from the inline-end and drift away — usually driven through the dropletToast() helper.",
  "description": "dropletToast(message, { tone, duration }) creates a shared <droplet-toaster> on <body> automatically; place one yourself to control stacking. The rail is an aria-live region and every toast carries a spoken tone prefix, so tone is never color-only. Each toast has a keyboard-reachable dismiss button and also dismisses on click or after its duration.",
  "attributes": [
    PANEL_COLOR,
    ...GLASS_ROWS,
    {
      "name": "quality",
      "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
      "default": "medium, or the nearest data-droplet-quality scope"
    },
    {
      "name": "position",
      "type": "\"top\" | \"bottom\"",
      "default": "top"
    }
  ],
  "properties": [RENDERING_TIER],
  "methods": [
    {
      "signature": "push(message, { tone = \"info\", duration = 3500 })"
    }
  ],
  "events": [RENDERING_EVENT],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-toast-radius",
      "default": "999px",
      "description": "Toast pill corner radius."
    },
    {
      "name": "--droplet-toast-font-size",
      "default": "14px",
      "description": "Toast text size."
    }
  ],
  "keyboard": [
    {
      "keys": "Tab, Enter / Space",
      "description": "Reaches and activates a toast's dismiss button."
    }
  ],
  "examples": [
    {
      "title": "Fire a toast",
      "code": "<droplet-button onclick=\"dropletToast('Saved!', { tone: 'success' })\">Toast</droplet-button>"
    }
  ]
};
