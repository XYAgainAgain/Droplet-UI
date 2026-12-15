import { LINK_ROWS } from '../shared.js';

export default {
  "tag": "droplet-menu-item",
  "group": "Overlays",
  "summary": "One entry inside <droplet-menu>: declarative value, disabled and danger states.",
  "attributes": [
    ...LINK_ROWS,
    {
      "name": "value",
      "type": "string",
      "default": "(text content)"
    }
  ],
  "properties": [
    {
      "name": "value",
      "type": "string"
    },
    {
      "name": "disabled",
      "type": "boolean"
    }
  ],
  "methods": [],
  "events": [],
  "slots": [],
  "parts": [],
  "cssProperties": [],
  "keyboard": [],
  "examples": [
    {
      "code": "<droplet-menu-item value=\"delete\" danger>Delete</droplet-menu-item>"
    }
  ]
};
