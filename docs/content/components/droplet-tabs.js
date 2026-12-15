import { GLASS_ROWS, RENDERING_EVENT, PANEL_COLOR, IN_FLOW_QUALITY, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-tabs",
  "group": "Navigation",
  "summary": "Tabbed views: a sliding soft-body pill tab bar with real tablist semantics and panels that bounce in.",
  "description": "The tab bar is a <droplet-segmented roles=\"tablist\">, so tabs are announced as tabs with aria-selected. Panels are light-DOM <droplet-tab-panel> children; each panel is named after its tab label.",
  "attributes": [
    IN_FLOW_QUALITY,
    PANEL_COLOR,
    ...GLASS_ROWS,
    {
      "name": "value",
      "type": "string",
      "default": "(the panel marked active, else the first)"
    }
  ],
  "properties": [
    { ...RENDERING_TIER },
    {
      "name": "value",
      "type": "string"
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
      "name": "change",
      "detail": "{ value }"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [],
  "keyboard": [
    {
      "keys": "Arrow keys",
      "description": "Move between tabs (direction-aware, wraps)."
    },
    {
      "keys": "Home / End",
      "description": "First / last tab."
    }
  ],
  "examples": [
    {
      "code": "<droplet-tabs>\n  <droplet-tab-panel label=\"Overview\" active>Project summary.</droplet-tab-panel>\n  <droplet-tab-panel label=\"Activity\">Recent events.</droplet-tab-panel>\n</droplet-tabs>"
    }
  ]
};
