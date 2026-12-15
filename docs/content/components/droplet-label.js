export default {
  "tag": "droplet-label",
  "group": "Forms",
  "summary": "A form label that pairs with any control via `for`: clicking focuses the target and the text becomes its accessible name.",
  "description": "Idrefs cannot cross shadow roots, so the label pushes its text into the target's `label` attribute — every Droplet form control maps that to an inner aria-label. Required state renders an asterisk plus screen-reader-only \"(required)\" text and sets aria-required on the target.",
  "attributes": [
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "medium"
    }
  ],
  "properties": [
    {
      "name": "target",
      "type": "Element | null"
    }
  ],
  "methods": [],
  "events": [],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-label-font-size",
      "default": "13.5px",
      "description": "Label font size."
    },
    {
      "name": "--droplet-label-gap",
      "default": "5px",
      "description": "Gap before the required marker."
    }
  ],
  "keyboard": [],
  "examples": [
    {
      "code": "<droplet-label for=\"apiEmail\" required>Email</droplet-label>\n<droplet-input id=\"apiEmail\" placeholder=\"you@example.com\"></droplet-input>"
    }
  ]
};
