export default {
  "tag": "droplet-pagination",
  "group": "Navigation",
  "summary": "Page navigation built from soft-body buttons, with a windowed page list and direction-aware arrows.",
  "attributes": [
    {
      "name": "total",
      "type": "number",
      "default": "1"
    },
    {
      "name": "page",
      "type": "number",
      "default": "1"
    },
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "small"
    }
  ],
  "properties": [
    {
      "name": "page",
      "type": "number"
    },
    {
      "name": "total",
      "type": "number"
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
      "detail": "{ page }"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-pagination-gap",
      "default": "7px",
      "description": "Gap between buttons."
    }
  ],
  "keyboard": [
    {
      "keys": "Tab + Enter / Space",
      "description": "Standard button navigation (each page is a droplet-button)."
    }
  ],
  "examples": [
    {
      "code": "<droplet-pagination total=\"12\" page=\"3\"></droplet-pagination>"
    }
  ]
};
