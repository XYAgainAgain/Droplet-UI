import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-range",
  "group": "Forms",
  "summary": "A dual-thumb range slider for picking a low/high interval, with two role=\"slider\" knobs carrying focus and ARIA and soft-body thumbs that squish as they drag.",
  "description": "Each thumb is a soft physics body that squishes when grabbed and leans into its travel; the accent fill spans the selected interval. Form-associated — submits its value as \"low,high\". Direction-aware: painting, knob placement (inset-inline-start) and arrow keys all mirror in RTL. Window-level drag listeners exist only for the duration of a drag and are cleaned up on release and on disconnect.",
  "attributes": [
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
      "name": "min",
      "type": "number (string attribute)",
      "default": "0"
    },
    {
      "name": "max",
      "type": "number (string attribute)",
      "default": "100"
    },
    {
      "name": "step",
      "type": "number (string attribute)",
      "default": "1"
    },
    {
      "name": "low",
      "type": "number (string attribute)",
      "default": "(min)"
    },
    {
      "name": "high",
      "type": "number (string attribute)",
      "default": "(max)"
    },
    {
      "name": "disabled",
      "type": "boolean",
      "default": "false"
    },
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "medium"
    },
    {
      "name": "variant",
      "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
      "default": "(theme accent)"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "input",
      "detail": "null"
    },
    {
      "name": "change",
      "detail": "null"
    }
  ],
  "properties": [
    RENDERING_TIER,
    {
      "name": "value",
      "type": "string (read-only)"
    }
  ],
  "methods": [
    {
      "signature": "focus (options?: FocusOptions)"
    },
    {
      "signature": "ripple(at?, strength?)"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-range-track-height",
      "default": "12px (9/12/14 per size)",
      "description": "Visual height of the track capsule, set per size attribute."
    },
    {
      "name": "--droplet-range-width",
      "default": "220px / 260px / 320px by size",
      "description": "Host width. Inherited, so one declaration on :root, a panel, or a scope sizes every range below it; 100% makes it fill its container, and the track re-measures on resize. A width rule on the element itself still wins."
    },
    {
      "name": "--droplet-range-thumb-size",
      "default": "28px (24/28/34 per size)",
      "description": "Diameter of the knob hit targets, matching the painted thumb bodies."
    },
    {
      "name": "--droplet-track",
      "default": "var(--droplet-color-background-neutral, #DADADA)",
      "description": "Track base color, resolved at paint time so theme flips recolor live."
    },
    {
      "name": "--droplet-accent",
      "default": "var(--droplet-color-background-accent, #0077CC)",
      "description": "Accent color for the interval fill and thumbs; variants override it through theme tokens."
    },
    {
      "name": "--droplet-ring",
      "default": "var(--droplet-accent, var(--droplet-color-border-focus, #0077CC))",
      "description": "Shared focus-ring token; keyboard focus is painted around the focused thumb in the active variant color at --droplet-ring-alpha opacity (50% by default)."
    },
    {
      "name": "--droplet-ring-alpha",
      "default": "0.5",
      "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
    }
  ],
  "keyboard": [
    {
      "keys": "Tab / Shift+Tab",
      "description": "Move between the low and high knobs."
    },
    {
      "keys": "ArrowRight / ArrowUp",
      "description": "Increase the focused knob by one step. ArrowRight follows reading direction: in RTL it decreases, like native sliders."
    },
    {
      "keys": "ArrowLeft / ArrowDown",
      "description": "Decrease the focused knob by one step (ArrowLeft increases in RTL)."
    },
    {
      "keys": "Shift + Arrow",
      "description": "Step by 10× the step increment."
    },
    {
      "keys": "PageUp / PageDown",
      "description": "Step by 10× the step increment."
    },
    {
      "keys": "Home / End",
      "description": "Jump the focused knob to min, or to the highest step that fits under max (max itself with step=\"any\"), clamped by the other knob."
    }
  ],
  "examples": [
    {
      "title": "Basic labeled interval",
      "code": "<droplet-range label=\"Price\" min=\"0\" max=\"500\" low=\"120\" high=\"360\"></droplet-range>"
    },
    {
      "title": "Sizes and variants",
      "code": "<droplet-range label=\"Threshold\" variant=\"mint\" size=\"large\" step=\"5\" low=\"20\" high=\"70\"></droplet-range>\n<droplet-range label=\"Alert band\" variant=\"rose\" size=\"small\"></droplet-range>"
    },
    {
      "title": "Reading the interval on commit",
      "code": "<droplet-range id=\"budget\" label=\"Budget\" min=\"0\" max=\"100\" low=\"25\" high=\"75\"></droplet-range>\n<script type=\"module\">\n  import './package.js';\n  document.getElementById('budget').addEventListener('change', (event) => {\n    const [low, high] = event.target.value.split(',').map(Number);\n    console.log({ low, high });\n  });\n</script>"
    }
  ]
};
