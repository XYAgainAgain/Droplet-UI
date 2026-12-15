import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-checkbox",
  "group": "Forms",
  "summary": "A squishy, form-associated checkbox with checked and mixed (indeterminate) states, painted as a soft-body square that pops when toggled.",
  "description": "A visually-hidden native <input type=\"checkbox\"> carries focus, keyboard behavior and the form value (via ElementInternals), while the soft-body square is painted on a canvas behind it. The check mark draws itself on with a dash sweep and overshoot; the indeterminate state shows a dash and reports aria-checked=\"mixed\", clearing on any user toggle.",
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
      "name": "indeterminate",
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
      "name": "indeterminate",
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
      "name": "--droplet-checkbox-size",
      "default": "32px",
      "description": "Width and height of the box (28 / 32 / 38 px across sizes)."
    },
    {
      "name": "--droplet-checkbox-gap",
      "default": "11px",
      "description": "Gap between the box and the label text."
    },
    {
      "name": "--droplet-checkbox-font-size",
      "default": "15.5px",
      "description": "Label font size."
    },
    {
      "name": "--droplet-checkbox-radius",
      "default": "13px",
      "description": "Corner radius used by the forced-colors border and focus-ring fallback."
    },
    {
      "name": "--droplet-checkbox-stroke-width",
      "default": "3.4",
      "description": "Stroke width of the check / dash mark."
    },
    {
      "name": "--droplet-checkbox-mark",
      "default": "var(--droplet-color-foreground-on-accent, #FFFFFF)",
      "description": "Color of the check and dash marks; variants pair it with the fill hue."
    },
    {
      "name": "--droplet-fill",
      "default": "var(--droplet-color-background-neutral, #DADADA)",
      "description": "Unchecked box fill (shared token)."
    },
    {
      "name": "--droplet-on",
      "default": "var(--droplet-color-background-accent, #0077CC)",
      "description": "Checked / indeterminate box fill (shared token)."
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
      "keys": "Space",
      "description": "Toggles the checkbox (native input behavior); a mixed state resolves to checked/unchecked."
    },
    {
      "keys": "Tab / Shift+Tab",
      "description": "Moves focus in and out; the jiggling canvas focus ring shows on keyboard focus."
    }
  ],
  "examples": [
    {
      "title": "Basic",
      "code": "<droplet-checkbox checked>Remember me</droplet-checkbox>"
    },
    {
      "title": "Indeterminate \"select all\"",
      "code": "<droplet-checkbox indeterminate id=\"all\">Select all</droplet-checkbox>\n<script>\n  document.getElementById('all').addEventListener('change', (e) => {\n    console.log('resolved to', e.target.checked);\n  });\n</script>"
    },
    {
      "title": "Sizes, variant and form value",
      "code": "<form>\n  <droplet-checkbox name=\"tos\" value=\"accepted\" size=\"large\" variant=\"mint\">Accept terms</droplet-checkbox>\n</form>"
    }
  ]
};
