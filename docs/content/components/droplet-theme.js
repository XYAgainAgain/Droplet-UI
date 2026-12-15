export default {
  "tag": "droplet-theme",
  "group": "Theming",
  "summary": "A theme provider that scopes the Droplet design tokens to its subtree: force light or dark, follow the OS, or re-tint the accent.",
  "description": "The provider is layout-neutral (`display: contents`). It scopes the complete token set through its shadow-host stylesheet, and canvas-painted components resolve those inherited tokens at draw time, so mode and accent changes repaint the subtree live. Inline token overrides on the provider still take precedence.",
  "attributes": [
    {
      "name": "mode",
      "type": "\"light\" | \"dark\" | \"auto\"",
      "default": "auto"
    }
  ],
  "properties": [
    {
      "name": "mode",
      "type": "string"
    },
    {
      "name": "accent",
      "type": "string | null"
    },
    {
      "name": "resolvedMode",
      "type": "\"light\" | \"dark\""
    }
  ],
  "methods": [
    {
      "signature": "sync()"
    }
  ],
  "events": [],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-color-*",
      "description": "Every global token can be overridden inline on the provider (e.g. style=\"--droplet-color-background-azure: #4F46E5\")."
    }
  ],
  "keyboard": [],
  "examples": [
    {
      "title": "Scoped dark mode",
      "code": "<droplet-theme mode=\"dark\">\n  <droplet-card style=\"padding: 4px\">\n    <droplet-button variant=\"mint\">Dark-token subtree</droplet-button>\n  </droplet-card>\n</droplet-theme>"
    },
    {
      "title": "Custom accent",
      "code": "<droplet-theme mode=\"auto\" accent=\"#7C3AED\">\n  <droplet-slider value=\"60\"></droplet-slider>\n</droplet-theme>"
    }
  ]
};
