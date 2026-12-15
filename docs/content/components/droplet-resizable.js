export default {
  "tag": "droplet-resizable",
  "group": "Navigation",
  "summary": "A resizable panel grid: drag the soft-body dividers, or resize from the keyboard.",
  "description": "Dividers follow the window-splitter pattern — focusable separators with live aria-valuenow (percent of the first pane). Horizontal drags and arrow keys respect reading direction.",
  "attributes": [
    {
      "name": "direction",
      "type": "\"horizontal\" | \"vertical\" | \"both\"",
      "default": "horizontal"
    }
  ],
  "properties": [
    {
      "name": "sizes",
      "type": "number[] | { cols, rows }"
    }
  ],
  "methods": [
    {
      "signature": "focus(options?)"
    }
  ],
  "events": [
    {
      "name": "change",
      "detail": "{ sizes }"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-resizable-handle",
      "description": "Divider handle color (platinum token)."
    },
    {
      "name": "--droplet-resizable-handle-active",
      "description": "Hover / drag handle color (accent token)."
    }
  ],
  "keyboard": [
    {
      "keys": "Arrow keys",
      "description": "Moves the focused divider one step (direction-aware on horizontal dividers)."
    }
  ],
  "examples": [
    {
      "title": "Side by side",
      "code": "<droplet-resizable style=\"height: 220px; width: 100%; border: 1px solid var(--droplet-color-border-default, #ECECEF); border-radius: 14px\">\n  <div style=\"padding: 14px\">Left</div>\n  <div style=\"padding: 14px\">Middle</div>\n  <div style=\"padding: 14px\">Right</div>\n</droplet-resizable>"
    },
    {
      "title": "Stacked",
      "code": "<droplet-resizable direction=\"vertical\" style=\"height: 260px; width: 100%; border: 1px solid var(--droplet-color-border-default, #ECECEF); border-radius: 14px\">\n  <div style=\"padding: 14px\">Top</div>\n  <div style=\"padding: 14px\">Bottom</div>\n</droplet-resizable>"
    },
    {
      "title": "Two axes",
      "code": "<droplet-resizable direction=\"both\" style=\"height: 280px; width: 100%; border: 1px solid var(--droplet-color-border-default, #ECECEF); border-radius: 14px\">\n  <div style=\"padding: 14px\">One</div>\n  <div style=\"padding: 14px\">Two</div>\n  <div style=\"padding: 14px\">Three</div>\n  <div style=\"padding: 14px\">Four</div>\n</droplet-resizable>"
    }
  ]
};
