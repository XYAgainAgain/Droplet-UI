export default {
  "tag": "droplet-divider",
  "group": "Surfaces",
  "summary": "A hairline separator: horizontal, vertical, or labeled.",
  "attributes": [
    {
      "name": "content",
      "type": "string",
      "default": "(text content)"
    },
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "medium"
    }
  ],
  "properties": [
    {
      "name": "content",
      "type": "string"
    },
    {
      "name": "label",
      "type": "string"
    }
  ],
  "methods": [],
  "events": [],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-divider",
      "description": "Line color (line token)."
    },
    {
      "name": "--droplet-divider-font-size",
      "default": "12px",
      "description": "Label font size."
    },
    {
      "name": "--droplet-divider-gap",
      "default": "14px",
      "description": "Gap between line and label."
    }
  ],
  "keyboard": [],
  "examples": [
    {
      "title": "Horizontal rule",
      "code": "<div style=\"width: 260px; display: grid; gap: 14px\">\n  Above the line\n  <droplet-divider></droplet-divider>\n  Below the line\n</div>"
    },
    {
      "title": "Labeled",
      "code": "<div style=\"width: 260px\">\n  <droplet-divider>or</droplet-divider>\n</div>"
    },
    {
      "title": "Vertical",
      "code": "<div style=\"display: flex; align-items: center; gap: 14px; height: 44px\">\n  Left\n  <droplet-divider direction=\"vertical\"></droplet-divider>\n  Right\n</div>"
    }
  ]
};
