import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-radio",
  "group": "Forms",
  "summary": "A soft-body radio button; radios sharing a name under the same root form a group with roving tabindex and direction-aware arrow-key navigation.",
  "description": "Because each radio's control lives in a separate shadow root, grouping (by the name attribute, scoped to the nearest document or shadow root), selection, roving tabindex and arrow-key navigation are coordinated by the component. The selected control pops with a scale spring and the dot lands with an overshoot.",
  "attributes": [
    {
      "name": "required",
      "type": "boolean",
      "default": "false"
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
      "default": "unset (this control has no resting motion)"
    },
    {
      "name": "checked",
      "type": "boolean",
      "default": "false"
    },
    {
      "name": "disabled",
      "type": "boolean",
      "default": "false"
    },
    {
      "name": "size",
      "type": "'small' | 'medium' | 'large'",
      "default": "medium"
    },
    {
      "name": "value",
      "type": "string",
      "default": "on"
    },
    {
      "name": "variant",
      "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
      "default": "(accent)"
    }
  ],
  "properties": [
    RENDERING_TIER,
    {
      "name": "checked",
      "type": "boolean"
    },
    {
      "name": "value",
      "type": "string"
    }
  ],
  "methods": [
    {
      "signature": "focus(options?: FocusOptions): void"
    },
    {
      "signature": "ripple(at?, strength?)"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "change",
      "detail": "null"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-radio-size",
      "default": "32px",
      "description": "Diameter of the control (28 / 32 / 38 px across sizes)."
    },
    {
      "name": "--droplet-radio-dot-size",
      "default": "12px",
      "description": "Diameter of the selected dot (10 / 12 / 14 px across sizes)."
    },
    {
      "name": "--droplet-radio-gap",
      "default": "11px",
      "description": "Gap between the control and the label text."
    },
    {
      "name": "--droplet-radio-font-size",
      "default": "15.5px",
      "description": "Label font size."
    },
    {
      "name": "--droplet-radio-dot-color",
      "default": "var(--droplet-color-foreground-on-accent, #FFFFFF)",
      "description": "Color of the selected dot; variants pair it with the fill hue."
    },
    {
      "name": "--droplet-fill",
      "default": "var(--droplet-color-background-neutral, #DADADA)",
      "description": "Unselected control fill (shared token)."
    },
    {
      "name": "--droplet-on",
      "default": "var(--droplet-color-background-accent, #0077CC)",
      "description": "Selected control fill (shared token)."
    },
    {
      "name": "--droplet-ring",
      "default": "var(--droplet-on, var(--droplet-color-border-focus, #0077CC))",
      "description": "Keyboard focus ring color painted on the canvas (shared token)."
    },
    {
      "name": "--droplet-ring-alpha",
      "default": "0.5",
      "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
    },
    {
      "name": "--droplet-label",
      "default": "var(--droplet-color-foreground-muted, #5D6474)",
      "description": "Label text color (shared token)."
    }
  ],
  "keyboard": [
    {
      "keys": "Space / Enter",
      "description": "Selects the focused radio."
    },
    {
      "keys": "ArrowRight / ArrowLeft",
      "description": "Moves focus and selection to the next / previous enabled radio in the group, wrapping; flipped automatically on RTL pages."
    },
    {
      "keys": "ArrowDown / ArrowUp",
      "description": "Moves focus and selection to the next / previous enabled radio, wrapping."
    },
    {
      "keys": "Home / End",
      "description": "Moves focus and selection to the first / last enabled radio in the group."
    },
    {
      "keys": "Tab",
      "description": "Enters the group at the selected radio (roving tabindex); a single Tab leaves it."
    }
  ],
  "examples": [
    {
      "title": "A named group",
      "code": "<droplet-radio name=\"plan\" value=\"pro\" checked>Pro</droplet-radio>\n<droplet-radio name=\"plan\" value=\"team\">Team</droplet-radio>\n<droplet-radio name=\"plan\" value=\"enterprise\" disabled>Enterprise</droplet-radio>"
    },
    {
      "title": "Listening for selection",
      "code": "<div id=\"hues\">\n  <droplet-radio name=\"hue\" value=\"mint\" variant=\"mint\" checked>Mint</droplet-radio>\n  <droplet-radio name=\"hue\" value=\"rose\" variant=\"rose\">Rose</droplet-radio>\n</div>\n<script>\n  document.getElementById('hues').addEventListener('change', (e) => {\n    console.log('picked', e.target.value);\n  });\n</script>"
    }
  ]
};
