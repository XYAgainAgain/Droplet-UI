export default {
  "tag": "droplet-breadcrumbs",
  "group": "Navigation",
  "summary": "A breadcrumb trail built from light-DOM children; the last item is the current page.",
  "description": "Rebuilds automatically when items change. The separator chevron mirrors in RTL and the trail is a labeled <nav> with aria-current on the last crumb.",
  "attributes": [
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "medium"
    }
  ],
  "properties": [],
  "methods": [
    {
      "signature": "focus(options?)"
    }
  ],
  "events": [],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-breadcrumbs-font-size",
      "default": "13.5px",
      "description": "Crumb font size."
    },
    {
      "name": "--droplet-breadcrumbs-radius",
      "default": "9px",
      "description": "Hover pill radius."
    }
  ],
  "keyboard": [],
  "examples": [
    {
      "code": "<droplet-breadcrumbs>\n  <a href=\"#\">Home</a><a href=\"#\">Library</a><span>Switch</span>\n</droplet-breadcrumbs>"
    }
  ]
};
