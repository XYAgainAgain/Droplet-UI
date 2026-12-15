import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-slider",
  "group": "Forms",
  "summary": "A single-value range slider whose accent thumb is a squishy soft body, backed by a hidden native range input for semantics and form participation.",
  "description": "A hidden native <input type=\"range\"> owns the value, keyboard semantics and form participation while the thumb — a soft physics body — squishes when grabbed, leans into its travel and carries a variant-colored focus ring. Direction-aware: in RTL layouts the value origin, painted accent fill and arrow keys mirror like a native range input. In forced-colors mode the component hands interaction back to the fully styleable native input.",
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
      "name": "value",
      "type": "number (string attribute)",
      "default": "50"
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
    },
    {
      "name": "origin",
      "type": "\"start\" | \"center\" | \"end\" | number",
      "default": "start"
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
      "type": "string"
    },
    {
      "name": "origin",
      "type": "string"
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
      "name": "--droplet-slider-track-height",
      "default": "12px (9/12/14 per size)",
      "description": "Visual height of the track capsule; the smoke-tested size scale sets it per size attribute."
    },
    {
      "name": "--droplet-slider-width",
      "default": "200px / 240px / 300px by size",
      "description": "Host width. Inherited, so one declaration on :root, a panel, or a scope sizes every slider below it; 100% makes sliders fill their container, and the track and thumb travel re-measure on resize. A width rule on the element itself still wins."
    },
    {
      "name": "--droplet-track",
      "default": "var(--droplet-color-background-neutral, #DADADA)",
      "description": "Track base color, resolved at paint time so theme flips recolor live."
    },
    {
      "name": "--droplet-accent",
      "default": "var(--droplet-color-background-accent, #0077CC)",
      "description": "Accent color for the value fill and the thumb; variants override it through theme tokens."
    },
    {
      "name": "--droplet-ring",
      "default": "var(--droplet-accent, var(--droplet-color-border-focus, #0077CC))",
      "description": "Shared focus-ring token; keyboard focus is painted around the thumb in the active variant color at --droplet-ring-alpha opacity (50% by default)."
    },
    {
      "name": "--droplet-ring-alpha",
      "default": "0.5",
      "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
    }
  ],
  "keyboard": [
    {
      "keys": "ArrowRight / ArrowUp",
      "description": "Increase by one step. ArrowRight follows reading direction: in RTL it decreases, like a native range input."
    },
    {
      "keys": "ArrowLeft / ArrowDown",
      "description": "Decrease by one step (ArrowLeft increases in RTL)."
    },
    {
      "keys": "Shift + Arrow",
      "description": "Step by 10× the step increment."
    },
    {
      "keys": "Home / End",
      "description": "Jump to the minimum / maximum value."
    }
  ],
  "examples": [
    {
      "title": "Basic labeled slider",
      "code": "<droplet-slider label=\"Volume\" min=\"0\" max=\"100\" value=\"40\"></droplet-slider>"
    },
    {
      "title": "Sizes and variants",
      "code": "<droplet-slider label=\"Warmth\" variant=\"amber\" size=\"small\" step=\"5\" value=\"25\"></droplet-slider>\n<droplet-slider label=\"Growth\" variant=\"mint\" size=\"large\" value=\"70\"></droplet-slider>"
    },
    {
      "title": "Signed values filling from zero",
      "code": "<droplet-slider label=\"Wind\" min=\"-1\" max=\"1\" step=\"0.01\" value=\"-0.4\" origin=\"center\"></droplet-slider>\n<droplet-slider label=\"Offset\" min=\"-20\" max=\"80\" value=\"35\" origin=\"0\"></droplet-slider>"
    },
    {
      "title": "In a form, reacting to commits",
      "code": "<form id=\"mix\">\n  <droplet-slider name=\"volume\" label=\"Volume\" value=\"60\"></droplet-slider>\n</form>\n<script type=\"module\">\n  import './package.js';\n  document.querySelector('droplet-slider').addEventListener('change', (event) => {\n    console.log('committed', event.target.value);\n  });\n</script>"
    }
  ]
};
