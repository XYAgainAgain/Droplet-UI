import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-switch",
  "group": "Forms",
  "summary": "A draggable soft-body switch: a capsule track whose thumb stretches like a liquid drop and whose color crossfades between off and on.",
  "description": "A visually-hidden native checkbox with role=\"switch\" carries focus, keyboard and the form value; the track and thumb are two coupled physics bodies painted on canvas. The thumb can be tapped or dragged past the midpoint; \"on\" always travels toward the inline end, so RTL pages mirror the travel, the drag release decision and the color progress.",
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
      "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)"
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
      "default": "theme accent"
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
      "name": "--droplet-switch-width",
      "default": "62px",
      "description": "Track width (50 / 62 / 74 px across sizes)."
    },
    {
      "name": "--droplet-switch-height",
      "default": "34px",
      "description": "Track height (28 / 34 / 40 px across sizes)."
    },
    {
      "name": "--droplet-switch-gap",
      "default": "12px",
      "description": "Gap between the track and the label text."
    },
    {
      "name": "--droplet-switch-font-size",
      "default": "15.5px",
      "description": "Label font size."
    },
    {
      "name": "--droplet-off",
      "default": "var(--droplet-color-background-neutral, #DADADA)",
      "description": "Track color at the off end of the crossfade (shared token; any CSS color works)."
    },
    {
      "name": "--droplet-on",
      "default": "var(--droplet-color-background-accent, #0077CC)",
      "description": "Track color at the on end of the crossfade (shared token; any CSS color works)."
    },
    {
      "name": "--droplet-switch-thumb-off",
      "default": "var(--droplet-color-background-white, #FFFFFF)",
      "description": "Thumb foreground over the off track."
    },
    {
      "name": "--droplet-switch-thumb-on",
      "default": "var(--droplet-color-foreground-on-accent, #FFFFFF)",
      "description": "Thumb foreground over the on track; explicit variants replace it with their paired on-color."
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
      "description": "Toggles the switch."
    },
    {
      "keys": "Tab / Shift+Tab",
      "description": "Moves focus in and out; the jiggling canvas focus ring shows on keyboard focus."
    }
  ],
  "examples": [
    {
      "title": "Basic",
      "code": "<droplet-switch checked>Wi-Fi</droplet-switch>"
    },
    {
      "title": "Sizes and variants",
      "code": "<droplet-switch size=\"small\" variant=\"azure\">Bluetooth</droplet-switch>\n<droplet-switch size=\"large\" variant=\"rose\" checked>Do not disturb</droplet-switch>"
    },
    {
      "title": "RTL mirroring and change events",
      "code": "<div dir=\"rtl\">\n  <droplet-switch id=\"sw\" checked>الإشعارات</droplet-switch>\n</div>\n<script>\n  document.getElementById('sw').addEventListener('change', (e) => {\n    console.log('now', e.target.checked ? 'on' : 'off');\n  });\n</script>"
    }
  ]
};
