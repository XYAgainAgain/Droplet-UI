import { GLASS_ROWS, RENDERING_EVENT, PANEL_COLOR, FLOATING_QUALITY, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-tooltip",
  "group": "Overlays",
  "summary": "A lightweight tooltip that anchors a themed bubble over its trigger on hover or keyboard focus.",
  "description": "The tooltip text is exposed as the trigger's accessible description via ARIA reflection (idrefs can't cross shadow roots). Escape dismisses without moving the pointer, and the bubble is hoverable (WCAG 1.4.13): it takes pointer events while shown and closes 200 ms after the pointer leaves both trigger and bubble (at once for touch). Opening another tooltip, by hover or focus, closes the open one at once, unless keyboard focus is holding it open. The bubble inverts with the theme and stays AA in both modes.",
  "attributes": [
    FLOATING_QUALITY,
    PANEL_COLOR,
    ...GLASS_ROWS,
    {
      "name": "intensity",
      "type": "number (0–1)",
      "default": "unset (as 0.5)"
    },
    {
      "name": "placement",
      "type": "\"top\" | \"bottom\" | \"left\" | \"right\" | \"start\" | \"end\"",
      "default": "top"
    },
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "medium"
    }
  ],
  "properties": [RENDERING_TIER],
  "methods": [
    {
      "signature": "show()"
    },
    {
      "signature": "hide()"
    }
  ],
  "events": [RENDERING_EVENT],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-tooltip-background",
      "description": "Bubble fill (defaults to the text token, inverting per theme)."
    },
    {
      "name": "--droplet-tooltip-max-width",
      "default": "240px",
      "description": "Bubble wrap width."
    },
    {
      "name": "--droplet-tooltip-color",
      "description": "Bubble text color (defaults to the surface token)."
    },
    {
      "name": "--droplet-tooltip-radius",
      "default": "11px",
      "description": "Bubble corner radius."
    },
    {
      "name": "--droplet-tooltip-font-size",
      "default": "12.5px",
      "description": "Bubble text size."
    },
    {
      "name": "--droplet-tooltip-padding-block",
      "description": "Bubble vertical padding."
    },
    {
      "name": "--droplet-tooltip-padding-inline",
      "description": "Bubble horizontal padding."
    }
  ],
  "keyboard": [
    {
      "keys": "Escape",
      "description": "Dismisses the visible tooltip."
    }
  ],
  "examples": [
    {
      "code": "<droplet-tooltip text=\"Copy link\" placement=\"top\">\n  <droplet-icon-button id=\"copy\" label=\"Copy\"></droplet-icon-button>\n</droplet-tooltip>\n\n<script type=\"module\">\n  import { dropletIcon } from './package.js';\n\n  copy.innerHTML = dropletIcon('link', { size: 18 });\n</script>"
    }
  ]
};
