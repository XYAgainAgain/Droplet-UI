import { GLASS_ROWS, RENDERING_EVENT, PANEL_COLOR, IN_FLOW_QUALITY, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-accordion",
  "group": "Surfaces",
  "summary": "Groups <droplet-collapsible> items; `single` mode bounces the others closed when one opens.",
  "attributes": [
    IN_FLOW_QUALITY,
    PANEL_COLOR,
    ...GLASS_ROWS
  ],
  "properties": [RENDERING_TIER],
  "methods": [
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
      "name": "--droplet-accordion-radius",
      "default": "12px",
      "description": "Corner radius of the grouped items."
    }
  ],
  "keyboard": [],
  "examples": [
    {
      "code": "<droplet-accordion single>\n  <droplet-collapsible open><span slot=\"header\">Motion</span>Soft and contained.</droplet-collapsible>\n  <droplet-collapsible><span slot=\"header\">Forms</span>Native and composed.</droplet-collapsible>\n</droplet-accordion>"
    }
  ]
};
