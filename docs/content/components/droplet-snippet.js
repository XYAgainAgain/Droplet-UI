import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-snippet",
  "group": "Surfaces",
  "summary": "Short copyable text (a command, a key, a color value, a link) in a soft-body box with a built-in copy button.",
  "attributes": [
    {
      "name": "label",
      "type": "string",
      "default": "\"Copy\""
    },
    {
      "name": "copied-label",
      "type": "string",
      "default": "\"Copied\""
    },
    {
      "name": "failed-label",
      "type": "string",
      "default": "\"Couldn’t copy\""
    },
    {
      "name": "text-label",
      "type": "string",
      "default": "the start of the text"
    },
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "medium"
    },
    {
      "name": "variant",
      "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
      "default": "theme surface"
    },
    {
      "name": "feel",
      "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
      "default": "gel, or the nearest data-droplet-feel scope"
    },
    {
      "name": "quality",
      "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
      "default": "medium, or the nearest data-droplet-quality scope"
    },
    ...GLASS_ROWS,
    {
      "name": "softness",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "bounce",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "viscosity",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "spread",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "depth",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "intensity",
      "type": "number (0–1)",
      "default": "unset (the feel preset's setting, else neutral)"
    },
    {
      "name": "idle",
      "type": "\"none\"",
      "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)"
    }
  ],
  "properties": [
    RENDERING_TIER,
    {
      "name": "value",
      "type": "string"
    },
    {
      "name": "disabled",
      "type": "boolean"
    },
    {
      "name": "multiline",
      "type": "boolean"
    },
    {
      "name": "button",
      "type": "HTMLButtonElement"
    }
  ],
  "methods": [
    {
      "signature": "copy()"
    },
    {
      "signature": "focus(options?)"
    },
    {
      "signature": "ripple(at?, strength?)"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "copied",
      "detail": "{ text: string }"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-snippet-font",
      "default": "var(--droplet-font-mono)",
      "description": "Font family of the text."
    },
    {
      "name": "--droplet-snippet-font-size",
      "default": "14px",
      "description": "Text size."
    },
    {
      "name": "--droplet-snippet-padding-block",
      "default": "10px",
      "description": "Space above and below the text."
    },
    {
      "name": "--droplet-snippet-padding-inline",
      "default": "14px",
      "description": "Space before the text; half of it follows the button."
    },
    {
      "name": "--droplet-snippet-radius",
      "default": "14px",
      "description": "Corner radius of the painted box (also shapes the membrane); the button takes 0.7 of it."
    },
    {
      "name": "--droplet-snippet-max-height",
      "default": "18lh",
      "description": "Height past which multiline content scrolls."
    }
  ],
  "keyboard": [
    {
      "keys": "Tab / Shift+Tab",
      "description": "Moves to the copy button, and to the text first when it overflows, so the keyboard can scroll it."
    },
    {
      "keys": "Enter / Space",
      "description": "On the button: squishes it and copies (native button activation)."
    },
    {
      "keys": "Arrow keys",
      "description": "On an overflowing text area: scrolls it."
    }
  ],
  "examples": [
    {
      "code": "<droplet-snippet>&lt;script type=\"module\" src=\"/droplet.js\"&gt;&lt;/script&gt;</droplet-snippet>"
    },
    {
      "title": "Copy something else",
      "code": "<droplet-snippet value=\"#7C3AED\">Accent: #7C3AED</droplet-snippet>"
    },
    {
      "title": "Multiline",
      "code": "<droplet-snippet multiline>npm i droplet-ui\nnpm run build</droplet-snippet>"
    }
  ]
};
