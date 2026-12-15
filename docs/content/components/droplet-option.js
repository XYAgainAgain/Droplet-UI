export default {
  "tag": "droplet-option",
  "group": "Forms",
  "summary": "Declarative option data for droplet-select: it carries a value, label text and selected/disabled state, hides itself and lets the parent select render the actual listbox rows.",
  "description": "The element sets display:none on connect and notifies its closest droplet-select whenever it connects or one of its observed attributes changes, so the select's rows, selection and panel size stay in sync with the light DOM. Its label text is HTML-escaped by the parent before rendering.",
  "attributes": [
    {
      "name": "value",
      "type": "string",
      "default": "text content"
    },
    {
      "name": "selected",
      "type": "boolean",
      "default": "false"
    },
    {
      "name": "disabled",
      "type": "boolean",
      "default": "false"
    }
  ],
  "events": [],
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
  "slots": [],
  "parts": [],
  "cssProperties": [],
  "keyboard": [],
  "examples": [
    {
      "title": "Options inside a select",
      "code": "<script type=\"module\" src=\"./src/components/select.js\"></script>\n\n<droplet-select placeholder=\"Choose a plan\">\n  <droplet-option value=\"free\">Free</droplet-option>\n  <droplet-option value=\"pro\" selected>Pro plan</droplet-option>\n  <droplet-option disabled>Enterprise (contact sales)</droplet-option>\n</droplet-select>"
    }
  ]
};
