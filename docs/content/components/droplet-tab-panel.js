export default {
  "tag": "droplet-tab-panel",
  "group": "Navigation",
  "summary": "One panel inside <droplet-tabs>: shown when its tab is active, hidden otherwise.",
  "attributes": [
    {
      "name": "value",
      "type": "string",
      "default": "(index)"
    }
  ],
  "properties": [
    {
      "name": "label",
      "type": "string"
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
      "code": "<droplet-tab-panel label=\"Overview\" active>…</droplet-tab-panel>"
    }
  ]
};
