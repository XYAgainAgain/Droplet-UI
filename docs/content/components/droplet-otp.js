export default {
  "tag": "droplet-otp",
  "group": "Forms",
  "summary": "A one-time-code input: one box per digit with typing, backspace, arrow and paste handling.",
  "description": "Form-associated (the joined code submits like a native field). The digit row is pinned left-to-right even on RTL pages, because codes read that way in every locale. The first box carries autocomplete=\"one-time-code\" so SMS autofill works.",
  "attributes": [
    {
      "name": "required",
      "type": "boolean",
      "default": "false"
    },
    {
      "name": "length",
      "type": "number",
      "default": "6"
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
      "name": "label",
      "type": "string",
      "default": "One-time code"
    }
  ],
  "properties": [
    {
      "name": "value",
      "type": "string"
    }
  ],
  "methods": [
    {
      "signature": "focus(options?)"
    }
  ],
  "events": [
    {
      "name": "input",
      "detail": "-"
    },
    {
      "name": "change",
      "detail": "-"
    },
    {
      "name": "complete",
      "detail": "{ value }"
    }
  ],
  "slots": [],
  "parts": [],
  "cssProperties": [
    {
      "name": "--droplet-otp-width",
      "default": "44px",
      "description": "Box width."
    },
    {
      "name": "--droplet-otp-height",
      "default": "52px",
      "description": "Box height."
    },
    {
      "name": "--droplet-otp-gap",
      "default": "9px",
      "description": "Gap between boxes."
    },
    {
      "name": "--droplet-otp-font-size",
      "default": "22px",
      "description": "Digit font size."
    },
    {
      "name": "--droplet-otp-radius",
      "default": "14px",
      "description": "Box corner radius."
    },
    {
      "name": "--droplet-otp-accent",
      "description": "Caret color (follows variant / accent token)."
    },
    {
      "name": "--droplet-ring",
      "description": "Focus border and outline color."
    }
  ],
  "keyboard": [
    {
      "keys": "0–9",
      "description": "Fills the box and hops to the next."
    },
    {
      "keys": "Backspace",
      "description": "Clears; on an empty box, hops back."
    },
    {
      "keys": "Arrow Left / Right",
      "description": "Move between boxes (physical order — the row is always LTR)."
    },
    {
      "keys": "Paste",
      "description": "Distributes pasted digits across the remaining boxes."
    }
  ],
  "examples": [
    {
      "code": "<droplet-otp length=\"6\"></droplet-otp>"
    }
  ]
};
