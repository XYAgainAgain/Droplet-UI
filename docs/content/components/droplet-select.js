import { GLASS_ROWS, RENDERING_EVENT, RENDERING_TIER } from '../shared.js';

export default {
  "tag": "droplet-select",
  "group": "Forms",
  "summary": "A form-associated dropdown on the ARIA combobox/listbox pattern whose trigger and option panel are both soft-body surfaces, with the panel unfolding out of the field — flipping above it when the viewport has no room below.",
  "description": "The trigger is one canvas-painted soft body and the option panel is a second one that springs open with an underdamped unfold, revealing rows with a light stagger. Options are declared as light-DOM <droplet-option> children and re-read live through a MutationObserver. Keyboard navigation, aria-expanded/aria-activedescendant, outside-press dismissal, dark-mode theme tokens, RTL layout and native form submission via ElementInternals are all built in. The open panel lives in the top layer (Popover API), so a scrolling or clipping ancestor never cuts it off: it follows the field as ancestors scroll and closes at once if the field is scrolled out of sight.",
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
      "name": "value",
      "type": "string",
      "default": "\"\""
    },
    {
      "name": "placeholder",
      "type": "string",
      "default": "\"Select…\""
    },
    {
      "name": "disabled",
      "type": "boolean",
      "default": "false"
    },
    {
      "name": "size",
      "type": "\"small\" | \"medium\" | \"large\"",
      "default": "\"medium\""
    },
    {
      "name": "variant",
      "type": "string",
      "default": "theme accent"
    },
    {
      "name": "open",
      "type": "boolean",
      "default": "false"
    }
  ],
  "events": [
    RENDERING_EVENT,
    {
      "name": "change",
      "detail": "null (no payload — read event.target.value)"
    }
  ],
  "properties": [
    RENDERING_TIER,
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
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-select-padding-inline",
      "description": "Inline padding inside the trigger.",
      "default": "18px"
    },
    {
      "name": "--droplet-select-font-size",
      "description": "Trigger and row font size.",
      "default": "15.5px"
    },
    {
      "name": "--droplet-select-radius",
      "description": "Trigger corner radius (also used by the focus-fallback outline).",
      "default": "16px"
    },
    {
      "name": "--droplet-select-gap",
      "description": "Gap between the value text and the chevron.",
      "default": "10px"
    },
    {
      "name": "--droplet-select-chevron-size",
      "description": "Width and height of the chevron icon.",
      "default": "16px"
    },
    {
      "name": "--droplet-select-row-height",
      "description": "Height of each option row (also drives the measured panel height).",
      "default": "44px"
    },
    {
      "name": "--droplet-select-row-padding-inline",
      "description": "Inline padding inside each option row.",
      "default": "14px"
    },
    {
      "name": "--droplet-select-row-radius",
      "description": "Corner radius of the active-row highlight.",
      "default": "11px"
    },
    {
      "name": "--droplet-dropdown-z-index",
      "description": "z-index applied to the host while the panel is open. The panel itself sits in the top layer, above any z-index; this only lifts the field.",
      "default": "9999"
    },
    {
      "name": "--droplet-fill",
      "description": "Shared token: resting trigger surface color.",
      "default": "var(--droplet-color-background-muted, #F4F5F7)"
    },
    {
      "name": "--droplet-label",
      "description": "Shared token: trigger and row text color.",
      "default": "var(--droplet-color-foreground-default, #1F2430)"
    },
    {
      "name": "--droplet-accent",
      "description": "Shared token: accent for the ring, focused border, active row and tick (set by variant).",
      "default": "var(--droplet-color-background-accent, #0077CC)"
    },
    {
      "name": "--droplet-ring",
      "description": "Shared token: painted focus-ring color.",
      "default": "var(--droplet-accent, var(--droplet-color-border-focus, #0077CC))"
    },
    {
      "name": "--droplet-ring-alpha",
      "default": "0.5",
      "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
    }
  ],
  "keyboard": [
    {
      "keys": "Enter / Space / ArrowDown / ArrowUp",
      "description": "When closed: opens the panel with the selected (or first) option active."
    },
    {
      "keys": "ArrowDown / ArrowUp",
      "description": "When open: moves the active option down/up, wrapping and skipping disabled options."
    },
    {
      "keys": "Home / End",
      "description": "When open: jumps to the first / last enabled option."
    },
    {
      "keys": "Enter / Space",
      "description": "When open: selects the active option, closes the panel and fires change."
    },
    {
      "keys": "Escape",
      "description": "When open: closes the panel without changing the selection and refocuses the trigger."
    },
    {
      "keys": "Tab",
      "description": "When open: closes the panel and lets focus move on."
    }
  ],
  "examples": [
    {
      "title": "Basic select with a labeled field",
      "code": "<script type=\"module\" src=\"./src/components/select.js\"></script>\n\n<droplet-select label=\"Plan\" placeholder=\"Choose a plan\">\n  <droplet-option value=\"free\">Free</droplet-option>\n  <droplet-option value=\"pro\" selected>Pro</droplet-option>\n  <droplet-option value=\"team\" disabled>Team (coming soon)</droplet-option>\n</droplet-select>\n\n<script>\n  document.querySelector('droplet-select')\n    .addEventListener('change', (event) => console.log(event.target.value));\n</script>"
    },
    {
      "title": "Sizes and accent variants",
      "code": "<script type=\"module\" src=\"./src/components/select.js\"></script>\n\n<droplet-select size=\"small\" variant=\"mint\" label=\"Region\" placeholder=\"Region\">\n  <droplet-option value=\"eu\">Europe</droplet-option>\n  <droplet-option value=\"us\">United States</droplet-option>\n</droplet-select>\n\n<droplet-select size=\"large\" variant=\"rose\" label=\"Priority\" value=\"high\">\n  <droplet-option value=\"low\">Low</droplet-option>\n  <droplet-option value=\"high\">High</droplet-option>\n</droplet-select>"
    },
    {
      "title": "Inside a native form (submits like a built-in field)",
      "code": "<script type=\"module\" src=\"./src/components/select.js\"></script>\n\n<form onsubmit=\"event.preventDefault(); alert(new FormData(this).get('tier'))\">\n  <droplet-select name=\"tier\" label=\"Tier\" placeholder=\"Pick a tier\">\n    <droplet-option value=\"starter\">Starter</droplet-option>\n    <droplet-option value=\"business\" selected>Business</droplet-option>\n  </droplet-select>\n  <button type=\"submit\">Submit</button>\n</form>"
    }
  ]
};
