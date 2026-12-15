export default {
  "tag": "droplet-segment",
  "group": "Forms",
  "summary": "Declarative data for one option inside <droplet-segmented>; the parent renders the actual control.",
  "attributes": [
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
      "name": "label",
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
      "code": "<droplet-segmented>\n  <droplet-segment value=\"on\" selected>On</droplet-segment>\n  <droplet-segment value=\"off\">Off</droplet-segment>\n</droplet-segmented>"
    }
  ]
};
