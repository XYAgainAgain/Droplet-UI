export default {
  "tag": "droplet-radio-group",
  "group": "Forms",
  "summary": "A labeled radiogroup container for droplet-radio items with legend, flow layout and size propagation.",
  "description": "The radios still group by their shared name attribute; this container adds role=\"radiogroup\" semantics with the legend linked as the accessible name via aria-labelledby, a wrapping flex layout (horizontal by default, vertical with direction=\"vertical\") and propagates its size attribute to child radios that have not set their own.",
  "attributes": [
    {
      "name": "direction",
      "type": "'horizontal' | 'vertical'",
      "default": "horizontal"
    }
  ],
  "properties": [],
  "methods": [],
  "events": [],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-radio-group-font-size",
      "default": "13.5px",
      "description": "Legend font size (12 / 13.5 / 15 px across sizes)."
    },
    {
      "name": "--droplet-radio-group-column-gap",
      "default": "20px",
      "description": "Inline gap between items (16 / 20 / 24 px across sizes)."
    },
    {
      "name": "--droplet-radio-group-row-gap",
      "default": "14px",
      "description": "Block gap between wrapped rows or stacked items (10 / 14 / 16 px across sizes)."
    },
    {
      "name": "--droplet-radio-group-legend-gap",
      "default": "10px",
      "description": "Space between the legend and the items (8 / 10 / 12 px across sizes)."
    },
    {
      "name": "--droplet-radio-group-legend-color",
      "default": "var(--droplet-color-foreground-muted, #5D6474)",
      "description": "Legend text color, themed via token."
    }
  ],
  "keyboard": [
    {
      "keys": "Arrow keys / Home / End",
      "description": "Handled by the child radios: move selection within the group (RTL-aware horizontal arrows)."
    }
  ],
  "examples": [
    {
      "title": "Basic group",
      "code": "<droplet-radio-group label=\"Plan\">\n  <droplet-radio name=\"plan\" value=\"free\" checked>Free</droplet-radio>\n  <droplet-radio name=\"plan\" value=\"pro\">Pro</droplet-radio>\n  <droplet-radio name=\"plan\" value=\"team\">Team</droplet-radio>\n</droplet-radio-group>"
    },
    {
      "title": "Size propagates to every radio",
      "code": "<div style=\"display: grid; gap: 18px\">\n  <droplet-radio-group label=\"Small\" size=\"small\">\n    <droplet-radio name=\"s1\" value=\"a\" checked>Alpha</droplet-radio>\n    <droplet-radio name=\"s1\" value=\"b\">Beta</droplet-radio>\n  </droplet-radio-group>\n  <droplet-radio-group label=\"Large\" size=\"large\">\n    <droplet-radio name=\"s2\" value=\"a\" checked>Alpha</droplet-radio>\n    <droplet-radio name=\"s2\" value=\"b\">Beta</droplet-radio>\n  </droplet-radio-group>\n</div>"
    }
  ]
};
