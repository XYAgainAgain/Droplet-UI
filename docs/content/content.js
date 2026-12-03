// Hand-authored docs prose: edit this, never the generated data.js; `npm run docs` flags drift

export const GROUP_ORDER = ["Theming","Actions","Forms","Feedback","Surfaces","Navigation","Overlays"];

// Physics settings a feel preset, an element's config, or a cascade scope can carry, beyond the six dials
export const SETTINGS = [
  { "name": "tempo", "unit": "× time", "default": "1", "description": "A time scale on everything the body does: 0.5 runs presses, waves, ripples, and flares at half speed, 2 at double. It composes with viscosity, which sets the springs; tempo then scales time on top. Bounded 0.1–4." },
  { "name": "ring", "unit": "damping ratio", "default": "0 (off)", "description": "Sets every spring pair to one damping ratio after the dials: 1 returns with no overshoot, lower values ring more, and 0 leaves the springs as the feel and bounce set them. Bounded 0–1.6; a positive value under 0.18 counts as 0.18, since lower rings for minutes." },
  { "name": "pressSize", "unit": "×", "default": "1", "description": "Multiplies how far a push moves the surface (its impulses, held forces, held shape, and caps) after the dials; 0 stills presses entirely. Bounded 0–4." },
  { "name": "reach", "unit": "×", "default": "1", "description": "Multiplies how wide a press and a rim wave's fronts spread along the edge, after the dials. Bounded 0.25–4." },
  { "name": "pressSink", "unit": "CSS px", "default": "3 (0 on jelly-* tags)", "description": "How far the rim recedes under a full press; the depth dial scales it. Bodies much smaller than twice the sink recede less. Bounded 0–40." },
  { "name": "pressTilt", "unit": "0–1", "default": "0.5 (0 on jelly-* tags)", "description": "The share of full tilt a press tips the body toward the pointer; axisDepth, which the depth dial scales, sets how far full tilt goes. Bounded 0–1." },
  { "name": "idleFlareRise", "unit": "s", "default": "0", "description": "How long a resting flare takes to swell before it throws off its rim wave; 0 lands at once. Bounded 0–4." },
  { "name": "idleFlareGapMin, idleFlareGapMax", "unit": "s", "default": "5, 12", "description": "The range each gap between resting flares is drawn from. Bounded 0.5–30 and 0.5–60." },
  { "name": "idleDriftTurnMin, idleDriftTurnMax", "unit": "s", "default": "4, 10", "description": "The range each interval between the drift's heading changes is drawn from. Bounded 0.5–60 and 0.5–120." }
];

export const COMPONENTS = [
  {
    "tag": "droplet-theme",
    "group": "Theming",
    "summary": "A theme provider that scopes the Droplet design tokens to its subtree: force light or dark, follow the OS, or re-tint the accent.",
    "description": "The provider is layout-neutral (`display: contents`). It scopes the complete token set through its shadow-host stylesheet, and canvas-painted components resolve those inherited tokens at draw time, so mode and accent changes repaint the subtree live. Inline token overrides on the provider still take precedence.",
    "attributes": [
      {
        "name": "mode",
        "type": "\"light\" | \"dark\" | \"auto\"",
        "default": "auto",
        "description": "The color scheme for this subtree. auto follows the operating system and updates live when it changes."
      },
      {
        "name": "accent",
        "type": "palette name | CSS color",
        "description": "Overrides --droplet-color-background-accent for the subtree. A palette name (e.g. \"mint\") maps through the active token set; any valid CSS color is used directly, including alpha-bearing colors. Invalid colors fall back to the theme accent. An accent that reads a token or currentColor, such as var(--brand), follows that value when an ancestor changes it inline, through a class, or through a slot change. A stylesheet edit, :hover, or a media query on an ancestor is not seen."
      }
    ],
    "properties": [
      {
        "name": "mode",
        "type": "string",
        "description": "The requested mode (reflects the attribute)."
      },
      {
        "name": "accent",
        "type": "string | null",
        "description": "The re-tinted accent hue for this subtree (reflects the attribute)."
      },
      {
        "name": "resolvedMode",
        "type": "\"light\" | \"dark\"",
        "description": "Read-only: the mode in effect right now, with auto resolved against the OS."
      }
    ],
    "methods": [
      {
        "signature": "sync()",
        "description": "Re-applies the resolved token set (called automatically on attribute and OS scheme changes)."
      }
    ],
    "events": [],
    "slots": [
      {
        "name": "(default)",
        "description": "The subtree to theme."
      }
    ],
    "parts": [],
    "cssProperties": [
      {
        "name": "--droplet-color-*",
        "description": "Every global token can be overridden inline on the provider (e.g. style=\"--droplet-color-background-azure: #4F46E5\")."
      }
    ],
    "keyboard": [],
    "examples": [
      {
        "title": "Scoped dark mode",
        "code": "<droplet-theme mode=\"dark\">\n  <droplet-card style=\"padding: 4px\">\n    <droplet-button variant=\"mint\">Dark-token subtree</droplet-button>\n  </droplet-card>\n</droplet-theme>"
      },
      {
        "title": "Custom accent",
        "code": "<droplet-theme mode=\"auto\" accent=\"#7C3AED\">\n  <droplet-slider value=\"60\"></droplet-slider>\n</droplet-theme>"
      }
    ]
  },
  {
    "tag": "droplet-button",
    "group": "Actions",
    "summary": "A capsule-shaped soft-body button with a real native <button> inside for keyboard and screen-reader support.",
    "description": "The soft-body membrane is painted on a canvas behind a shadow-DOM <button>, so activation, focus and ARIA semantics are fully native. Pointer presses dent the membrane under the finger and follow it; Enter/Space squish it from the center. click events bubble out composed and type=\"submit\"/\"reset\" drive the owner <form> (the nearest ancestor, or the one named by form=), submitting with this button's name, value, and form* overrides. The host is form-associated, so :disabled matches it and a disabled <fieldset> disables it.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "variant",
        "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
        "default": "theme accent (azure when uncustomized)",
        "description": "Fill/label color pair, resolved through theme tokens so the same markup adapts to dark mode. Omitting variant uses the accent/on-accent pair; explicit variants use their own contrast pair."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\" (accepts \"sm\" | \"md\" | \"lg\", canonicalized on connect)",
        "default": "medium",
        "description": "Size scale: heights 42 / 62 / 72px with matching min-width, inline padding and font size."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Disables the inner native button, removes it from the tab order, dims the host to 55% opacity and blocks pointer events."
      },
      {
        "name": "type",
        "type": "\"button\" | \"submit\" | \"reset\"",
        "default": "button",
        "description": "Button behavior. submit/reset drive the owner <form> (requestSubmit() with a native stand-in submitter / reset()). Observed live."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name mapped to aria-label on the inner native button, for icon-only buttons whose slotted content has no text. Observed live; removing the attribute removes the aria-label."
      },
      {
        "name": "block",
        "type": "boolean",
        "description": "Renders the button as a full-width block element."
      },
      {
        "name": "shape",
        "type": "\"pill\" | \"square\"",
        "default": "pill",
        "description": "Membrane silhouette. \"square\" swaps the pill for a smaller rounded-rectangle radius (0.32 × height, matching droplet-icon-button's default square); any other value (or none) keeps the full pill. Observed live — changing it reshapes the membrane in place."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Submitted as name=value when this button submits its form. A native stand-in button carries it, so SubmitEvent.submitter and new FormData(form, event.submitter) include it (read the FormData synchronously inside the submit listener)."
      },
      {
        "name": "value",
        "type": "string",
        "description": "Value paired with name in the submission."
      },
      {
        "name": "form",
        "type": "string",
        "description": "ID of the owner <form> when the button sits outside it; without it the nearest ancestor form owns the button."
      },
      {
        "name": "formaction",
        "type": "string (URL)",
        "description": "Per-submitter override of the form's action, as on a native submit button; applies only when this button submits."
      },
      {
        "name": "formmethod",
        "type": "\"get\" | \"post\" | \"dialog\"",
        "description": "Per-submitter override of the form's method, as on a native submit button; applies only when this button submits."
      },
      {
        "name": "formenctype",
        "type": "string",
        "description": "Per-submitter override of the form's enctype, as on a native submit button; applies only when this button submits."
      },
      {
        "name": "formtarget",
        "type": "string",
        "description": "Per-submitter override of the form's target, as on a native submit button; applies only when this button submits."
      },
      {
        "name": "formnovalidate",
        "type": "boolean",
        "description": "Submits without running constraint validation, as on a native submit button."
      }
    ],
    "events": [
      {
        "name": "click",
        "description": "The native activation event from the inner button, re-targeted to the host (composed, bubbles). Fires on pointer tap or Enter/Space.",
        "detail": "None — a native PointerEvent/MouseEvent, not a CustomEvent."
      }
    ],
    "properties": [
      {
        "name": "button",
        "type": "HTMLButtonElement",
        "description": "The inner native shadow-DOM button (available after first connect)."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?: FocusOptions): void",
        "description": "Routes programmatic focus into the inner native button (host focus is also delegated automatically)."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "Button content: text label and/or icon elements (slotted svg/img are pointer-events: none so presses always land on the button)."
      }
    ],
    "parts": [
      {
        "name": "button",
        "description": "The inner native <button> element."
      },
      {
        "name": "droplet",
        "description": "The canvas the soft body is painted on (from the DropletElement base)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-button-height",
        "default": "62px (42px small, 72px large)",
        "description": "Height of the inner button."
      },
      {
        "name": "--droplet-button-radius",
        "default": "999px (pill); shape=\"square\" is 0.32 x height",
        "description": "Corner radius of the painted surface (a plain-px value overrides the shape)."
      },
      {
        "name": "--droplet-button-min-width",
        "default": "168px (42px small, 200px large)",
        "description": "Minimum width of the inner button."
      },
      {
        "name": "--droplet-button-padding-inline",
        "default": "30px (16px small, 38px large)",
        "description": "Logical horizontal padding of the inner button."
      },
      {
        "name": "--droplet-button-font-size",
        "default": "16px (14px small, 18px large)",
        "description": "Label font size."
      },
      {
        "name": "--droplet-button-gap",
        "default": "9px",
        "description": "Flex gap between slotted icon and label content."
      },
      {
        "name": "--droplet-fill",
        "default": "var(--droplet-color-background-accent, #0077CC)",
        "description": "Consumed shared token: the membrane fill color, set by the variant attribute; override to tint a single button."
      },
      {
        "name": "--droplet-label",
        "default": "var(--droplet-color-foreground-on-accent, #FFFFFF)",
        "description": "Consumed shared token: the label text color paired with the fill by the variant attribute."
      },
      {
        "name": "--droplet-ring",
        "default": "var(--droplet-fill, var(--droplet-color-border-focus, #0077CC))",
        "description": "Consumed shared token: the canvas-painted focus-ring color; defaults to the fill so the ring matches the button."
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
        "description": "Moves focus to / away from the button (host focus is delegated to the inner native button; a wobbling ring is painted on the canvas when focus is keyboard-visible)."
      },
      {
        "keys": "Enter / Space",
        "description": "Press-and-hold squishes the membrane from the center with a haptic tick; releasing lets it spring back and fires click (native button activation)."
      }
    ],
    "examples": [
      {
        "title": "Basic buttons",
        "code": "<droplet-button>Create account</droplet-button>\n<droplet-button variant=\"rose\" size=\"small\">Delete</droplet-button>\n<droplet-button variant=\"platinum\" size=\"large\" disabled>Unavailable</droplet-button>"
      },
      {
        "title": "Driving a form",
        "code": "<form onsubmit=\"event.preventDefault(); this.querySelector('output').value = 'Submitted!'\">\n  <droplet-input name=\"email\" type=\"email\" label=\"Email\" placeholder=\"you@example.com\"></droplet-input>\n  <droplet-button type=\"submit\" variant=\"mint\">Save</droplet-button>\n  <droplet-button type=\"reset\" variant=\"platinum\">Reset</droplet-button>\n  <output></output>\n</form>"
      },
      {
        "title": "Full-width block button",
        "code": "<div style=\"max-width: 360px\">\n  <droplet-button block size=\"large\">Continue</droplet-button>\n</div>"
      }
    ]
  },
  {
    "tag": "droplet-icon-button",
    "group": "Actions",
    "summary": "A compact square or round soft-body button sized for a single icon, named for screen readers via its label attribute.",
    "description": "A real <button> in the shadow DOM carries keyboard and ARIA semantics while the membrane is painted behind it. shape=\"circle\" reshapes the membrane into a full circle (radius = size / 2) in place — the box size is unchanged, so the canvas never flickers. Give every icon-only button a label so assistive technology has an accessible name.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name mapped to aria-label on the inner native button. Strongly recommended: the slotted icon usually has no text alternative. Observed live; removing the attribute removes the aria-label."
      },
      {
        "name": "shape",
        "type": "\"circle\" | \"square\"",
        "default": "square (rounded, radius = 0.32 × size)",
        "description": "Membrane silhouette. \"circle\" rounds the soft body to a full circle; \"square\" (or omitting the attribute) keeps the rounded square — the same vocabulary droplet-button and droplet-badge use. Observed live — changing it reshapes the membrane in place."
      },
      {
        "name": "variant",
        "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
        "default": "theme accent (azure when uncustomized)",
        "description": "Fill/label color pair, resolved through theme tokens so the same markup adapts to dark mode. Omitting variant uses accent/on-accent."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\" (accepts \"sm\" | \"md\" | \"lg\", canonicalized on connect)",
        "default": "medium",
        "description": "Size scale: 40 / 48 / 56px square with matching corner radius, font size and slotted-svg icon size. All sizes exceed the 24px minimum target size."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Disables the inner native button, removes it from the tab order, dims the host to 55% opacity and blocks pointer events."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Form control name, reflected by the name property. An icon button is form-associated (so :disabled and disabled fieldsets work) but never submits a value."
      }
    ],
    "events": [
      {
        "name": "click",
        "description": "The native activation event from the inner button, re-targeted to the host (composed, bubbles). Fires on pointer tap or Enter/Space.",
        "detail": "None — a native PointerEvent/MouseEvent, not a CustomEvent."
      }
    ],
    "properties": [
      {
        "name": "button",
        "type": "HTMLButtonElement",
        "description": "The inner native shadow-DOM button (available after first connect)."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?: FocusOptions): void",
        "description": "Routes programmatic focus into the inner native button (host focus is also delegated automatically)."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "The icon: an emoji/text glyph or an <svg> (slotted svg is auto-sized via --droplet-icon-button-icon-size)."
      }
    ],
    "parts": [
      {
        "name": "button",
        "description": "The inner native <button> element."
      },
      {
        "name": "droplet",
        "description": "The canvas the soft body is painted on (from the DropletElement base)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-icon-button-size",
        "default": "48px (40px small, 56px large)",
        "description": "Width and height of the inner square button."
      },
      {
        "name": "--droplet-icon-button-radius",
        "default": "16px (13px small, 18px large)",
        "description": "Corner radius of the inner button and its forced-colors focus outline."
      },
      {
        "name": "--droplet-icon-button-font-size",
        "default": "18px (16px small, 20px large)",
        "description": "Font size for text/emoji icons."
      },
      {
        "name": "--droplet-icon-button-icon-size",
        "default": "20px (18px small, 23px large)",
        "description": "Width and height applied to a slotted <svg> icon."
      },
      {
        "name": "--droplet-fill",
        "default": "var(--droplet-color-background-accent, #0077CC)",
        "description": "Consumed shared token: the membrane fill color, set by the variant attribute."
      },
      {
        "name": "--droplet-label",
        "default": "var(--droplet-color-foreground-on-accent, #FFFFFF)",
        "description": "Consumed shared token: the icon/glyph color paired with the fill by the variant attribute."
      },
      {
        "name": "--droplet-ring",
        "default": "var(--droplet-fill, var(--droplet-color-border-focus, #0077CC))",
        "description": "Consumed shared token: the canvas-painted focus-ring color; defaults to the fill so the ring matches the button."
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
        "description": "Moves focus to / away from the button (host focus is delegated to the inner native button; a wobbling ring is painted on the canvas when focus is keyboard-visible)."
      },
      {
        "keys": "Enter / Space",
        "description": "Press-and-hold squishes the membrane from the center with a haptic tick; releasing lets it spring back and fires click (native button activation)."
      }
    ],
    "examples": [
      {
        "title": "Icon buttons with the built-in Fluent icons",
        "code": "<droplet-icon-button id=\"search\" label=\"Search\"></droplet-icon-button>\n<droplet-icon-button id=\"favorite\" label=\"Favorite\" variant=\"rose\"></droplet-icon-button>\n<droplet-icon-button id=\"settings\" label=\"Settings\" variant=\"graphite\" size=\"large\"></droplet-icon-button>\n\n<script type=\"module\">\n  import { dropletIcon } from './package.js';\n\n  search.innerHTML   = dropletIcon('search');\n  favorite.innerHTML = dropletIcon('heart');\n  settings.innerHTML = dropletIcon('settings');\n</script>"
      },
      {
        "title": "Circle shape",
        "code": "<droplet-icon-button id=\"close\" label=\"Close\" shape=\"circle\" variant=\"platinum\"></droplet-icon-button>\n\n<script type=\"module\">\n  import { dropletIcon } from './package.js';\n\n  close.innerHTML = dropletIcon('dismiss', { size: 16 });\n</script>"
      },
      {
        "title": "Any inline SVG works as the icon",
        "code": "<droplet-icon-button label=\"Custom\">\n  <svg viewBox=\"0 0 24 24\" width=\"20\" height=\"20\" fill=\"currentColor\" aria-hidden=\"true\">\n    <path d=\"…\" />\n  </svg>\n</droplet-icon-button>"
      }
    ]
  },
  {
    "tag": "droplet-checkbox",
    "group": "Forms",
    "summary": "A squishy, form-associated checkbox with checked and mixed (indeterminate) states, painted as a soft-body square that pops when toggled.",
    "description": "A visually-hidden native <input type=\"checkbox\"> carries focus, keyboard behavior and the form value (via ElementInternals), while the soft-body square is painted on a canvas behind it. The check mark draws itself on with a dash sweep and overshoot; the indeterminate state shows a dash and reports aria-checked=\"mixed\", clearing on any user toggle.",
    "attributes": [
      {
        "name": "required",
        "type": "boolean",
        "default": "false",
        "description": "Invalid (validity.valueMissing) while unchecked, so a form will not submit until it is checked. A form reset returns the box to its markup state, an ancestor <fieldset disabled> disables it, and a <label for> naming it toggles it."
      },
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (this control has no resting motion)",
        "description": "Accepted so markup and scopes shared with other controls stay valid; this control never steps its main surface at rest, so it has no resting ripple, flare, or drift under any feel and \"none\" changes nothing."
      },
      {
        "name": "checked",
        "type": "boolean",
        "default": "false",
        "description": "Whether the checkbox is checked. Reflected; updated by user toggles."
      },
      {
        "name": "indeterminate",
        "type": "boolean",
        "default": "false",
        "description": "Mixed state: shows a dash mark and reports aria-checked=\"mixed\" via the native input. Cleared automatically when the user toggles."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "default": "false",
        "description": "Disables the control: dimmed, removed from the tab order, ignores pointer input."
      },
      {
        "name": "size",
        "type": "'small' | 'medium' | 'large'",
        "default": "medium",
        "description": "Size scale (box 28 / 32 / 38 px). The sm / md / lg aliases are accepted and canonicalized in place."
      },
      {
        "name": "value",
        "type": "string",
        "default": "on",
        "description": "The form value submitted while checked (nothing is submitted when unchecked)."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Form field name used on submission (native form association through ElementInternals)."
      },
      {
        "name": "variant",
        "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
        "default": "(accent)",
        "description": "The checked fill hue, resolved through theme tokens. Unset, the theme accent is used."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Explicit accessible name mapped to the inner input's aria-label; overrides the slotted text for assistive technology."
      }
    ],
    "properties": [
      {
        "name": "checked",
        "type": "boolean",
        "description": "Gets/sets the checked state (reflects the attribute)."
      },
      {
        "name": "indeterminate",
        "type": "boolean",
        "description": "Gets/sets the mixed state (reflects the attribute)."
      },
      {
        "name": "value",
        "type": "string",
        "description": "Gets or sets the submitted form value. Default: \"on\"."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?: FocusOptions): void",
        "description": "Moves focus to the hidden native input."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion. It does nothing here: the box never steps its body."
      }
    ],
    "events": [
      {
        "name": "change",
        "detail": "null",
        "description": "Fired after every user toggle (composed, bubbling). Not fired for programmatic changes."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "The visible label text, rendered next to the box and included in the click target and accessible name."
      }
    ],
    "parts": [
      {
        "name": "wrap",
        "description": "The <label> row wrapping box and text."
      },
      {
        "name": "input",
        "description": "The visually-hidden native checkbox input."
      },
      {
        "name": "droplet",
        "description": "The canvas the soft-body square is painted on (from the DropletElement base)."
      }
    ],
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
  },
  {
    "tag": "droplet-input",
    "group": "Forms",
    "summary": "A single-line text field on a soft-body surface: focus lifts and rings the membrane and each keystroke ripples the surface at the caret.",
    "description": "Wraps a real native <input> over the canvas-painted soft body, so keyboard, IME and assistive-technology behavior are native. Form-associated via ElementInternals, so it submits with a `name` like any built-in field. Caret ripples are measured in the input's own font and are direction-aware, landing under the caret in both LTR and RTL.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "value",
        "type": "string",
        "default": "\"\"",
        "description": "The text value. Setting the attribute replaces the inner input's value and updates the submitted form value."
      },
      {
        "name": "placeholder",
        "type": "string",
        "description": "Hint text shown while empty, rendered in the muted text token color."
      },
      {
        "name": "type",
        "type": "string",
        "default": "text",
        "description": "Input type: text, search, email, url, tel, password, number, date, month, week, time, datetime-local, or file; any other value runs as text. A named file field submits its files, or one empty file entry when none are chosen, as native does (jelly-input submits nothing). Password fields measure bullet glyphs for the caret ripple."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name for the field, mapped to aria-label on the inner native input. Use it whenever there is no visible <label>."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Form field name used on submission (native form association through ElementInternals)."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "default": "false",
        "description": "Disables the inner input, removes it from the tab order and paints the surface with the platinum token."
      },
      {
        "name": "readonly",
        "type": "boolean",
        "default": "false",
        "description": "Makes the inner input read-only while keeping it focusable."
      },
      {
        "name": "autocomplete",
        "type": "string",
        "description": "Forwarded to the inner input's autocomplete (ignored while no-autofill is set)."
      },
      {
        "name": "no-autofill",
        "type": "boolean",
        "default": "false",
        "description": "Suppresses autofill: sets autocomplete=\"off\", disables autocorrect/autocapitalize/spellcheck and sets the opt-out attributes common password managers respect (data-lpignore, data-1p-ignore, data-bwignore, data-form-type)."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Size scale (host 220x46 / 280x56 / 340x64). The sm/md/lg aliases are accepted and canonicalized in place, including on dynamic changes."
      },
      {
        "name": "required",
        "type": "boolean",
        "description": "Forwarded to the inner native control and enforced through constraint validation (validity, checkValidity(), :invalid, :state(user-invalid)). An empty field is valueMissing."
      },
      {
        "name": "minlength",
        "type": "number",
        "description": "Forwarded to the inner native control and enforced through constraint validation (validity, checkValidity(), :invalid, :state(user-invalid)). Shorter user-entered text is tooShort."
      },
      {
        "name": "maxlength",
        "type": "number",
        "description": "Forwarded to the inner native control and enforced through constraint validation (validity, checkValidity(), :invalid, :state(user-invalid)). The inner input stops accepting text past this length."
      },
      {
        "name": "pattern",
        "type": "string (regular expression)",
        "description": "Forwarded to the inner native control and enforced through constraint validation (validity, checkValidity(), :invalid, :state(user-invalid)). A value that does not match the whole pattern is patternMismatch."
      },
      {
        "name": "min",
        "type": "string",
        "description": "Forwarded to the inner native control and enforced through constraint validation (validity, checkValidity(), :invalid, :state(user-invalid)). Lower bound for number, range, and date/time types."
      },
      {
        "name": "max",
        "type": "string",
        "description": "Forwarded to the inner native control and enforced through constraint validation (validity, checkValidity(), :invalid, :state(user-invalid)). Upper bound for number, range, and date/time types."
      },
      {
        "name": "step",
        "type": "string",
        "description": "Forwarded to the inner native control and enforced through constraint validation (validity, checkValidity(), :invalid, :state(user-invalid)). Step granularity for number, range, and date/time types."
      },
      {
        "name": "inputmode",
        "type": "string",
        "description": "Virtual keyboard hint, forwarded to the inner input."
      },
      {
        "name": "enterkeyhint",
        "type": "string",
        "description": "Label hint for the virtual keyboard Enter key, forwarded to the inner input."
      }
    ],
    "events": [
      {
        "name": "input",
        "detail": "null",
        "description": "Re-dispatched from the host as a composed, bubbling CustomEvent on every edit, after the form value is updated."
      },
      {
        "name": "change",
        "detail": "null",
        "description": "Re-dispatched from the host as a composed, bubbling CustomEvent when the value is committed (native change does not cross the shadow boundary)."
      }
    ],
    "slots": [],
    "properties": [
      {
        "name": "value",
        "type": "string",
        "description": "Read/write text value; setting it also updates the submitted form value (live from the inner control once built)."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?: FocusOptions)",
        "description": "Routes programmatic focus into the inner native input."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "parts": [
      {
        "name": "droplet",
        "description": "The canvas that paints the soft body, fill, border and focus ring (from the DropletElement base)."
      },
      {
        "name": "input",
        "description": "The inner native <input>."
      },
      {
        "name": "ring",
        "description": "The forced-colors fallback focus-ring element (transparent otherwise; the real ring is canvas-painted)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-input-padding-inline",
        "default": "20px (16px small, 24px large)",
        "description": "Inline padding of the text box."
      },
      {
        "name": "--droplet-input-font-size",
        "default": "16px (14.5px small, 17px large)",
        "description": "Font size of the field text."
      },
      {
        "name": "--droplet-input-radius",
        "default": "16px (14px small, 18px large)",
        "description": "Corner radius of the forced-colors fallback ring (the canvas shape radius is derived from the host height)."
      },
      {
        "name": "--droplet-fill",
        "default": "var(--droplet-color-background-muted, #F4F5F7)",
        "description": "Resting surface fill read by the canvas at paint time; flips with the theme. Focus paints var(--droplet-color-background-surface), disabled paints var(--droplet-color-background-neutral)."
      },
      {
        "name": "--droplet-label",
        "default": "var(--droplet-color-foreground-default, #1F2430)",
        "description": "Text color of the field. Placeholder uses var(--droplet-color-foreground-muted)."
      },
      {
        "name": "--droplet-accent",
        "default": "var(--droplet-color-background-accent, #0077CC)",
        "description": "Focused border and ring hue; retint per subtree via <droplet-theme accent>."
      },
      {
        "name": "--droplet-ring",
        "default": "var(--droplet-accent, var(--droplet-color-border-focus, #0077CC))",
        "description": "Focus ring color painted on the canvas (softened with color-mix)."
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
        "description": "Moves focus into / out of the field (host focus is delegated to the inner input); focus pops the membrane and shows the ring."
      },
      {
        "keys": "Printable keys, Backspace, Delete",
        "description": "Native text editing; each edit ripples the membrane at the caret, direction-aware in RTL."
      },
      {
        "keys": "Arrow keys / Home / End",
        "description": "Native caret movement inside the field, honoring the text direction."
      }
    ],
    "examples": [
      {
        "title": "Email field in a form",
        "code": "<form>\n  <droplet-input label=\"Email\" type=\"email\" name=\"email\" placeholder=\"you@example.com\"></droplet-input>\n</form>"
      },
      {
        "title": "Invite code without autofill",
        "code": "<droplet-input size=\"large\" label=\"Invite code\" placeholder=\"Invite code\" no-autofill></droplet-input>"
      },
      {
        "title": "RTL field (ripples follow the caret)",
        "code": "<div dir=\"rtl\">\n  <droplet-input label=\"שם מלא\" placeholder=\"שם מלא\"></droplet-input>\n</div>"
      }
    ]
  },
  {
    "tag": "droplet-label",
    "group": "Forms",
    "summary": "A form label that pairs with any control via `for`: clicking focuses the target and the text becomes its accessible name.",
    "description": "Idrefs cannot cross shadow roots, so the label pushes its text into the target's `label` attribute — every Droplet form control maps that to an inner aria-label. Required state renders an asterisk plus screen-reader-only \"(required)\" text and sets aria-required on the target.",
    "attributes": [
      {
        "name": "for",
        "type": "element id",
        "description": "Id of the control to focus on click and to name."
      },
      {
        "name": "required",
        "type": "boolean",
        "description": "Shows the required marker and conveys required state to the target."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Label type scale."
      }
    ],
    "properties": [
      {
        "name": "target",
        "type": "Element | null",
        "description": "Read-only: the element the `for` attribute resolves to."
      }
    ],
    "methods": [],
    "events": [],
    "slots": [
      {
        "name": "(default)",
        "description": "The label text."
      }
    ],
    "parts": [
      {
        "name": "label",
        "description": "The inner label element."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-label-font-size",
        "default": "13.5px",
        "description": "Label font size."
      },
      {
        "name": "--droplet-label-gap",
        "default": "5px",
        "description": "Gap before the required marker."
      }
    ],
    "keyboard": [],
    "examples": [
      {
        "code": "<droplet-label for=\"apiEmail\" required>Email</droplet-label>\n<droplet-input id=\"apiEmail\" placeholder=\"you@example.com\"></droplet-input>"
      }
    ]
  },
  {
    "tag": "droplet-option",
    "group": "Forms",
    "summary": "Declarative option data for droplet-select: it carries a value, label text and selected/disabled state, hides itself and lets the parent select render the actual listbox rows.",
    "description": "The element sets display:none on connect and notifies its closest droplet-select whenever it connects or one of its observed attributes changes, so the select's rows, selection and panel size stay in sync with the light DOM. Its label text is HTML-escaped by the parent before rendering.",
    "attributes": [
      {
        "name": "value",
        "description": "The value submitted and reflected by the parent select when this option is chosen. Falls back to the option's trimmed text content when omitted.",
        "type": "string",
        "default": "text content"
      },
      {
        "name": "selected",
        "description": "Marks this option as the current selection. The parent select maintains it as the user picks options (only the chosen option keeps it).",
        "type": "boolean",
        "default": "false"
      },
      {
        "name": "disabled",
        "description": "Makes the option unselectable: its row is dimmed, skipped by keyboard navigation and ignores clicks.",
        "type": "boolean",
        "default": "false"
      }
    ],
    "events": [],
    "properties": [
      {
        "name": "value",
        "description": "The value attribute, else the trimmed text content; setting it writes the value attribute.",
        "type": "string"
      },
      {
        "name": "label",
        "description": "Read-only: the trimmed text content, shown in the trigger and the listbox row.",
        "type": "string"
      },
      {
        "name": "disabled",
        "description": "Read-only: true when the disabled attribute is present.",
        "type": "boolean"
      }
    ],
    "methods": [],
    "slots": [
      {
        "name": "(default)",
        "description": "The option's label text (plain text; it is escaped before rendering, so markup is displayed literally, never parsed)."
      }
    ],
    "parts": [],
    "cssProperties": [],
    "keyboard": [],
    "examples": [
      {
        "title": "Options inside a select",
        "code": "<script type=\"module\" src=\"./src/components/select.js\"></script>\n\n<droplet-select placeholder=\"Choose a plan\">\n  <droplet-option value=\"free\">Free</droplet-option>\n  <droplet-option value=\"pro\" selected>Pro plan</droplet-option>\n  <droplet-option disabled>Enterprise (contact sales)</droplet-option>\n</droplet-select>"
      }
    ]
  },
  {
    "tag": "droplet-otp",
    "group": "Forms",
    "summary": "A one-time-code input: one box per digit with typing, backspace, arrow and paste handling.",
    "description": "Form-associated (the joined code submits like a native field). The digit row is pinned left-to-right even on RTL pages, because codes read that way in every locale. The first box carries autocomplete=\"one-time-code\" so SMS autofill works.",
    "attributes": [
      {
        "name": "tabindex",
        "type": "number",
        "description": "A negative value takes every digit box out of the Tab order; the boxes still take focus by pointer or script. Removing it restores the default. jelly-otp discards the attribute, as Jelly UI did."
      },
      {
        "name": "required",
        "type": "boolean",
        "default": "false",
        "description": "Invalid (validity.valueMissing) until every box is filled, since a partial code is not usable. A form reset clears it, and an ancestor <fieldset disabled> disables every box."
      },
      {
        "name": "length",
        "type": "number",
        "default": "6",
        "description": "How many digit boxes to render. Changing it rebuilds the boxes."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Box density scale."
      },
      {
        "name": "variant",
        "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
        "default": "(theme accent)",
        "description": "Caret and focus accent hue, resolved through theme tokens. Without a variant the theme's --droplet-color-background-accent is used."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Disables every box (observed live)."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Form field name used on submission (native form association through ElementInternals)."
      },
      {
        "name": "label",
        "type": "string",
        "default": "One-time code",
        "description": "Accessible name for the digit group."
      }
    ],
    "properties": [
      {
        "name": "value",
        "type": "string",
        "description": "Get or set the joined code across all boxes."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?)",
        "description": "Focuses the first box."
      }
    ],
    "events": [
      {
        "name": "input",
        "detail": "-",
        "description": "Fires on every digit change."
      },
      {
        "name": "change",
        "detail": "-",
        "description": "Fires when the code reaches full length (matches the other form controls)."
      },
      {
        "name": "complete",
        "detail": "{ value }",
        "description": "Also fires when every box is filled, carrying the value."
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
  },
  {
    "tag": "droplet-radio",
    "group": "Forms",
    "summary": "A soft-body radio button; radios sharing a name under the same root form a group with roving tabindex and direction-aware arrow-key navigation.",
    "description": "Because each radio's control lives in its own shadow root, grouping (by the name attribute, scoped to the nearest document or shadow root), selection, roving tabindex and arrow-key navigation are coordinated by the component itself. The selected control pops with a scale spring and the dot lands with an overshoot.",
    "attributes": [
      {
        "name": "form",
        "type": "string (a form id)",
        "description": "Associates the radio with a form by id, as on native controls. Radios group by tree, name, and form owner, so the same name in two forms makes two groups."
      },
      {
        "name": "required",
        "type": "boolean",
        "default": "false",
        "description": "Makes the whole group (every radio sharing the name) invalid until one of them is selected, as native radios do. A form reset returns each radio to its markup state."
      },
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (this control has no resting motion)",
        "description": "Accepted so markup and scopes shared with other controls stay valid; this control never steps its main surface at rest, so it has no resting ripple, flare, or drift under any feel and \"none\" changes nothing."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Group key: radios with the same name under the same root (document or shadow root) are mutually exclusive."
      },
      {
        "name": "checked",
        "type": "boolean",
        "default": "false",
        "description": "Whether this radio is selected. Selecting one deselects the rest of its group."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "default": "false",
        "description": "Disables the radio: dimmed, skipped by arrow navigation, removed from the tab order."
      },
      {
        "name": "size",
        "type": "'small' | 'medium' | 'large'",
        "default": "medium",
        "description": "Size scale (control 28 / 32 / 38 px). The sm / md / lg aliases are accepted and canonicalized in place."
      },
      {
        "name": "value",
        "type": "string",
        "default": "on",
        "description": "The form value submitted while selected."
      },
      {
        "name": "variant",
        "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
        "default": "(accent)",
        "description": "The selected fill hue, resolved through theme tokens."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Explicit accessible name (aria-label on the control); overrides the slotted text for assistive technology."
      }
    ],
    "properties": [
      {
        "name": "checked",
        "type": "boolean",
        "description": "Gets/sets the selected state (reflects the attribute). Programmatic set does not deselect siblings; use user interaction or clear them explicitly."
      },
      {
        "name": "value",
        "type": "string",
        "description": "Gets or sets the submitted form value. Default: \"on\"."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?: FocusOptions): void",
        "description": "Moves focus to the inner role=\"radio\" control."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion. It does nothing here: the dot never steps its body."
      }
    ],
    "events": [
      {
        "name": "change",
        "detail": "null",
        "description": "Fired when the user selects this radio (click, Space/Enter, or arrow-move selection). Composed and bubbling."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "The visible label text; linked to the control with aria-labelledby, so it is the accessible name."
      }
    ],
    "parts": [
      {
        "name": "wrap",
        "description": "The row wrapping control and text (whole row is clickable)."
      },
      {
        "name": "control",
        "description": "The circular role=\"radio\" element that carries focus."
      },
      {
        "name": "droplet",
        "description": "The canvas the soft-body circle is painted on (from the DropletElement base)."
      }
    ],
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
  },
  {
    "tag": "droplet-radio-group",
    "group": "Forms",
    "summary": "A labeled radiogroup container for droplet-radio items with legend, flow layout and size propagation.",
    "description": "The radios still group by their shared name attribute; this container adds role=\"radiogroup\" semantics with the legend linked as the accessible name via aria-labelledby, a wrapping flex layout (horizontal by default, vertical with direction=\"vertical\") and propagates its size attribute to child radios that have not set their own.",
    "attributes": [
      {
        "name": "tabindex",
        "type": "number",
        "description": "A negative value takes the group's radios out of the Tab order; a radio still takes focus by pointer or script, and the arrow keys work from there. A non-negative value makes the group itself a Tab stop too, as on a native fieldset. jelly-radio-group ignores the attribute, as Jelly UI did."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Legend text shown above the items and linked to the group as its accessible name."
      },
      {
        "name": "direction",
        "type": "'horizontal' | 'vertical'",
        "default": "horizontal",
        "description": "Layout of the items: wrapping row (default) or stacked column."
      },
      {
        "name": "size",
        "type": "'small' | 'medium' | 'large'",
        "description": "Scales the legend/gaps and is propagated to child droplet-radio elements that did not declare their own size (including radios slotted in later). The sm / md / lg aliases are accepted."
      }
    ],
    "properties": [],
    "methods": [],
    "events": [],
    "slots": [
      {
        "name": "(default)",
        "description": "The droplet-radio items (other content is allowed but the group semantics target radios)."
      }
    ],
    "parts": [
      {
        "name": "legend",
        "description": "The legend text element."
      },
      {
        "name": "items",
        "description": "The role=\"radiogroup\" flex container holding the slotted radios."
      }
    ],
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
  },
  {
    "tag": "droplet-range",
    "group": "Forms",
    "summary": "A dual-thumb range slider for picking a low/high interval, with two role=\"slider\" knobs carrying focus and ARIA and soft-body thumbs that squish as they drag.",
    "description": "Each thumb is a soft physics body that squishes when grabbed and leans into its travel; the accent fill spans the selected interval. Form-associated — submits its value as \"low,high\". Direction-aware: painting, knob placement (inset-inline-start) and arrow keys all mirror in RTL. Window-level drag listeners exist only for the duration of a drag and are cleaned up on release and on disconnect.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (this control has no resting motion)",
        "description": "Accepted so markup and scopes shared with other controls stay valid; the thumb carries waves from ripple() but has no resting ripple, flare, or drift under any feel, so \"none\" changes nothing."
      },
      {
        "name": "min",
        "type": "number (string attribute)",
        "default": "0",
        "description": "Lower bound of the whole range. Changing it live re-clamps the current low/high values."
      },
      {
        "name": "max",
        "type": "number (string attribute)",
        "default": "100",
        "description": "Upper bound of the whole range. Changing it live re-clamps the current low/high values."
      },
      {
        "name": "step",
        "type": "number (string attribute)",
        "default": "1",
        "description": "Increment values snap to, counted from min: drags, keyboard steps, and the low and high values all land on the grid, like a native range. step=\"any\" turns snapping off, so drags are continuous. A non-positive or invalid step is treated as 1."
      },
      {
        "name": "low",
        "type": "number (string attribute)",
        "default": "(min)",
        "description": "The lower selected value. Clamped into [min, max], snapped to the step grid, and kept ≤ high."
      },
      {
        "name": "high",
        "type": "number (string attribute)",
        "default": "(max)",
        "description": "The upper selected value. Clamped into [min, max], snapped to the step grid, and kept ≥ low."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name prefix for the two knobs: with label=\"Price\" they announce as \"Price minimum\" and \"Price maximum\"; without it, \"Minimum\" and \"Maximum\"."
      },
      {
        "name": "aria-valuetext",
        "type": "string",
        "description": "Text both knobs announce in place of their numbers. Without it (or a per-thumb attribute) each knob announces its number. Update it as the values change."
      },
      {
        "name": "low-valuetext",
        "type": "string",
        "description": "Text the minimum knob announces in place of its number (\"$120\"); beats aria-valuetext. Update it on input. It names the knob, not the low attribute: when low is above high the bounds swap, so describe the sorted values."
      },
      {
        "name": "high-valuetext",
        "type": "string",
        "description": "Text the maximum knob announces in place of its number; beats aria-valuetext. Update it on input. Like low-valuetext, it names the knob."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "default": "false",
        "description": "Disables the control: 50% opacity, no pointer events, knobs leave the tab order and gain aria-disabled."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Size scale (220×30 / 260×36 / 320×44 host, 9/12/14px track, 24/28/34px knobs); --droplet-range-width overrides the width. The sm/md/lg aliases are accepted and rewritten in place to the canonical names."
      },
      {
        "name": "variant",
        "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
        "default": "(theme accent)",
        "description": "Accent hue for the interval fill and thumbs, resolved through theme tokens so dark mode adapts. Without a variant the theme's --droplet-color-background-accent is used."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Form field name; the submitted value is \"low,high\" (standard form-associated custom element behavior)."
      }
    ],
    "events": [
      {
        "name": "input",
        "description": "Fired continuously as either bound changes from dragging or keyboard stepping. Composed and bubbling; read element.value for the \"low,high\" string.",
        "detail": "null"
      },
      {
        "name": "change",
        "description": "Fired when an adjustment is committed: on pointer release after a drag, or after each keyboard step. A canceled drag restores the values the drag started from and fires input, never change. Composed and bubbling.",
        "detail": "null"
      }
    ],
    "properties": [
      {
        "name": "value",
        "type": "string (read-only)",
        "description": "The current interval serialized as \"low,high\". Set values via the low/high attributes."
      }
    ],
    "methods": [
      {
        "signature": "focus (options?: FocusOptions)",
        "description": "Moves focus to the active knob (the one most recently focused or dragged; the high knob initially)."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion. The thumbs carry it: an angle sends one around each, and a point picks the nearer thumb."
      }
    ],
    "slots": [],
    "parts": [
      {
        "name": "wrap",
        "description": "The positioning container spanning the host."
      },
      {
        "name": "track",
        "description": "The drag-surface strip aligned to the painted track (touch-action: none; pointer target extended to 24px tall; pressing it grabs the nearest knob)."
      },
      {
        "name": "knob",
        "description": "The two invisible role=\"slider\" grab/focus targets riding over the painted thumbs (one per bound, in low/high order)."
      },
      {
        "name": "droplet",
        "description": "The canvas the track, interval fill and thumbs are painted on (from the DropletElement base)."
      }
    ],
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
  },
  {
    "tag": "droplet-segment",
    "group": "Forms",
    "summary": "Declarative data for one option inside <droplet-segmented>; the parent renders the actual control.",
    "attributes": [
      {
        "name": "value",
        "type": "string",
        "default": "(text content)",
        "description": "The value reported when this segment is selected."
      },
      {
        "name": "selected",
        "type": "boolean",
        "description": "Marks the initially selected segment."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Makes the segment unselectable."
      }
    ],
    "properties": [
      {
        "name": "value",
        "type": "string",
        "description": "Read-only resolved value."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Read-only visible label (the text content)."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Read-only disabled state."
      }
    ],
    "methods": [],
    "events": [],
    "slots": [
      {
        "name": "(default)",
        "description": "The segment label text."
      }
    ],
    "parts": [],
    "cssProperties": [],
    "keyboard": [],
    "examples": [
      {
        "code": "<droplet-segmented>\n  <droplet-segment value=\"on\" selected>On</droplet-segment>\n  <droplet-segment value=\"off\">Off</droplet-segment>\n</droplet-segmented>"
      }
    ]
  },
  {
    "tag": "droplet-segmented",
    "group": "Forms",
    "summary": "A capsule track of mutually exclusive options with a soft-body pill that slides, leans and stretches between segments.",
    "description": "Form-associated; presented as a radiogroup by default, or as a real tablist with roles=\"tablist\" (this is how <droplet-tabs> uses it). Options are declarative <droplet-segment> children and can change at any time.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "value",
        "type": "string",
        "description": "The selected segment value (reflected as segments are picked)."
      },
      {
        "name": "roles",
        "type": "\"radiogroup\" | \"tablist\"",
        "default": "radiogroup",
        "description": "The ARIA presentation: radiogroup/radio with aria-checked, or tablist/tab with aria-selected."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Density scale (sm/md/lg accepted and canonicalized)."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Disables the whole control."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Form field name for FormData."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name for the group, mapped to aria-label on the inner radiogroup / tablist wrapper."
      }
    ],
    "properties": [
      {
        "name": "value",
        "type": "string",
        "description": "Get or set the selected value."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?)",
        "description": "Focuses the active segment."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "events": [
      {
        "name": "change",
        "detail": "{ value }",
        "description": "Fires when the selected segment changes (composed, bubbles)."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "<droplet-segment> children (hidden data; the control renders them)."
      }
    ],
    "parts": [
      {
        "name": "droplet",
        "description": "The canvas (from the DropletElement base)."
      },
      {
        "name": "wrap",
        "description": "The segment button row."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-track",
        "description": "Track fill behind the pill (defaults through the platinum token)."
      },
      {
        "name": "--droplet-pill",
        "description": "The sliding pill fill (defaults through the accent token)."
      },
      {
        "name": "--droplet-label",
        "description": "Resting segment label color."
      },
      {
        "name": "--droplet-label-on",
        "description": "Active segment label color."
      },
      {
        "name": "--droplet-segmented-font-size",
        "default": "14.5px",
        "description": "Segment label size (scales with size)."
      },
      {
        "name": "--droplet-segmented-min-width",
        "description": "Minimum width of each segment."
      },
      {
        "name": "--droplet-segmented-gap",
        "description": "Gap between a segment's icon and label."
      },
      {
        "name": "--droplet-segmented-padding",
        "description": "Padding around the track."
      },
      {
        "name": "--droplet-segmented-padding-inline",
        "description": "Segment horizontal padding."
      },
      {
        "name": "--droplet-ring-alpha",
        "default": "0.5",
        "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
      }
    ],
    "keyboard": [
      {
        "keys": "Arrow keys",
        "description": "Move the selection (horizontal arrows follow reading direction; wraps, skips disabled segments)."
      },
      {
        "keys": "Home / End",
        "description": "Jump to the first / last enabled segment."
      }
    ],
    "examples": [
      {
        "title": "Time range picker",
        "code": "<droplet-segmented value=\"week\">\n  <droplet-segment value=\"day\">Day</droplet-segment>\n  <droplet-segment value=\"week\">Week</droplet-segment>\n  <droplet-segment value=\"month\">Month</droplet-segment>\n</droplet-segmented>"
      }
    ]
  },
  {
    "tag": "droplet-select",
    "group": "Forms",
    "summary": "A form-associated dropdown on the ARIA combobox/listbox pattern whose trigger and option panel are both soft-body surfaces, with the panel unfolding out of the field — flipping above it when the viewport has no room below.",
    "description": "The trigger is one canvas-painted soft body and the option panel is a second one that springs open with an underdamped unfold, revealing rows with a light stagger. Options are declared as light-DOM <droplet-option> children and re-read live through a MutationObserver. Keyboard navigation, aria-expanded/aria-activedescendant, outside-press dismissal, dark-mode theme tokens, RTL layout and native form submission via ElementInternals are all built in. The open panel lives in the top layer (Popover API), so a scrolling or clipping ancestor never cuts it off: it follows the field as ancestors scroll and closes at once if the field is scrolled out of sight.",
    "attributes": [
      {
        "name": "required",
        "type": "boolean",
        "default": "false",
        "description": "Invalid (validity.valueMissing) until an option is chosen. A form reset returns to the option selected in markup, and an ancestor <fieldset disabled> closes and disables it."
      },
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "value",
        "description": "The selected option's value. Reflected: setting it selects the matching option (an unknown value is ignored, an empty value clears the selection back to the placeholder).",
        "type": "string",
        "default": "\"\""
      },
      {
        "name": "placeholder",
        "description": "Text shown in the trigger while nothing is selected, rendered in the muted text color.",
        "type": "string",
        "default": "\"Select…\""
      },
      {
        "name": "label",
        "description": "Accessible name for the field, mapped to aria-label on the inner combobox trigger button.",
        "type": "string"
      },
      {
        "name": "disabled",
        "description": "Disables the trigger, removes it from the tab order, dims the surface and blocks pointer interaction.",
        "type": "boolean",
        "default": "false"
      },
      {
        "name": "size",
        "description": "Size scale: small (210×46, 38px rows), medium (240×54, 44px rows), or large (280×62, 50px rows). The sm/md/lg aliases are accepted and canonicalized in place.",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "\"medium\""
      },
      {
        "name": "variant",
        "description": "Accent hue used for the focus ring, focused border, active-row highlight and selected tick: white, rose, amber, azure, mint, platinum, or graphite. Unset, the accent follows the theme's --droplet-color-background-accent.",
        "type": "string",
        "default": "theme accent"
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "open",
        "description": "Present while the option panel is open. Managed by the component (read-only state hook for styling); also raises the host's z-index via --droplet-dropdown-z-index.",
        "type": "boolean",
        "default": "false"
      },
      {
        "name": "name",
        "description": "Standard form-field name; the component is form-associated and submits the selected option's value through ElementInternals.",
        "type": "string"
      }
    ],
    "events": [
      {
        "name": "change",
        "description": "Fired when the user commits a selection (pointer click or Enter/Space on the active option). Composed and bubbling; read the new value from the element's value property.",
        "detail": "null (no payload — read event.target.value)"
      }
    ],
    "properties": [
      {
        "name": "value",
        "description": "Gets the selected option's value ('' when nothing is selected); setting it selects the matching option or clears the selection when empty.",
        "type": "string"
      }
    ],
    "methods": [
      {
        "signature": "focus(options?: FocusOptions): void",
        "description": "Moves keyboard focus onto the inner trigger button (host focus is also delegated automatically)."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "One or more <droplet-option> elements. They are hidden data — the select renders its own listbox rows from their value, label text, selected and disabled state and re-syncs whenever they change."
      }
    ],
    "parts": [
      {
        "name": "droplet",
        "description": "The trigger's canvas surface (the painted soft body), from the DropletElement base."
      },
      {
        "name": "trigger",
        "description": "The combobox trigger button containing the value text and chevron."
      },
      {
        "name": "value",
        "description": "The span showing the selected label or the placeholder."
      },
      {
        "name": "panel",
        "description": "The floating dropdown container holding the panel canvas and the option list."
      },
      {
        "name": "panel-mask",
        "description": "The clip-path wrapper that reveals the option list as the surface unfolds."
      }
    ],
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
  },
  {
    "tag": "droplet-slider",
    "group": "Forms",
    "summary": "A single-value range slider whose accent thumb is a squishy soft body, backed by a hidden native range input for semantics and form participation.",
    "description": "A hidden native <input type=\"range\"> owns the value, keyboard semantics and form participation while the thumb — a soft physics body — squishes when grabbed, leans into its travel and carries a variant-colored focus ring. Direction-aware: in RTL layouts the value origin, painted accent fill and arrow keys mirror like a native range input. In forced-colors mode the component hands interaction back to the fully styleable native input.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (this control has no resting motion)",
        "description": "Accepted so markup and scopes shared with other controls stay valid; the thumb carries waves from ripple() but has no resting ripple, flare, or drift under any feel, so \"none\" changes nothing."
      },
      {
        "name": "value",
        "type": "number (string attribute)",
        "default": "50",
        "description": "Current value. Clamped to [min, max] by the underlying native range input; updating it moves the soft-body thumb."
      },
      {
        "name": "min",
        "type": "number (string attribute)",
        "default": "0",
        "description": "Lower bound of the range."
      },
      {
        "name": "max",
        "type": "number (string attribute)",
        "default": "100",
        "description": "Upper bound of the range."
      },
      {
        "name": "step",
        "type": "number (string attribute)",
        "default": "1",
        "description": "Increment used by keyboard stepping. If missing or non-positive, keyboard steps fall back to 1/100 of the span."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name, mapped to aria-label on the hidden native input. Provide this (or an external label) so the slider has a name."
      },
      {
        "name": "aria-valuetext",
        "type": "string",
        "description": "Text announced in place of the number (\"Sunrise\", \"$40\"), forwarded to the hidden native input. Update it in an input listener so it tracks the value. Removing it clears only the text the slider forwarded, so the input reads its number again unless text was set on the input directly."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "default": "false",
        "description": "Disables the control: 50% opacity, no pointer events, removed from the tab order, form value still reported."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Size scale (200×30 / 240×36 / 300×44 host, 9/12/14px track, 24/28/34px thumb); --droplet-slider-width overrides the width. The sm/md/lg aliases are accepted and rewritten in place to the canonical names."
      },
      {
        "name": "variant",
        "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
        "default": "(theme accent)",
        "description": "Accent hue for the fill and thumb, resolved through theme tokens so dark mode adapts. Without a variant the theme's --droplet-color-background-accent is used."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Form field name (standard form-associated custom element behavior via ElementInternals)."
      },
      {
        "name": "origin",
        "type": "\"start\" | \"center\" | \"end\" | number",
        "default": "start",
        "description": "Where the accent fill starts. start fills from the inline-start edge like a native range; end fills from the far edge; center fills outward from the middle of the span; a number fills from that value (origin=\"0\" on a -1 to 1 slider), so a signed control reads as a push either way. Mirrors in RTL. Anything else reads as start."
      }
    ],
    "events": [
      {
        "name": "input",
        "description": "Fired continuously while the value changes from dragging or keyboard stepping. Composed and bubbling; read element.value for the current value.",
        "detail": "null"
      },
      {
        "name": "change",
        "description": "Fired when a value is committed: on pointer release after a drag, or after each keyboard step. A canceled drag restores the value the drag started from and fires input, never change. Composed and bubbling.",
        "detail": "null"
      }
    ],
    "properties": [
      {
        "name": "value",
        "type": "string",
        "description": "Gets or sets the current value. Setting reflects into the thumb position, ARIA and the form value."
      },
      {
        "name": "origin",
        "type": "string",
        "description": "Reflects the origin attribute: reads the canonical start, center, end, or number (start for anything unrecognized); setting a string or number writes the attribute, and null removes it."
      }
    ],
    "methods": [
      {
        "signature": "focus (options?: FocusOptions)",
        "description": "Moves focus to the hidden native range input (the keyboard target)."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion. The thumb carries the wave."
      }
    ],
    "slots": [],
    "parts": [
      {
        "name": "wrap",
        "description": "The positioning container spanning the host."
      },
      {
        "name": "input",
        "description": "The hidden native <input type=\"range\"> (revealed and fully interactive in forced-colors mode)."
      },
      {
        "name": "track",
        "description": "The drag-surface strip aligned to the painted track (touch-action: none; pointer target extended to 24px tall)."
      },
      {
        "name": "droplet",
        "description": "The canvas the track, accent fill and thumb are painted on (from the DropletElement base)."
      }
    ],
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
  },
  {
    "tag": "droplet-switch",
    "group": "Forms",
    "summary": "A draggable soft-body switch: a capsule track whose thumb stretches like a liquid drop and whose color crossfades between off and on.",
    "description": "A visually-hidden native checkbox with role=\"switch\" carries focus, keyboard and the form value; the track and thumb are two coupled physics bodies painted on canvas. The thumb can be tapped or dragged past the midpoint; \"on\" always travels toward the inline end, so RTL pages mirror the travel, the drag release decision and the color progress.",
    "attributes": [
      {
        "name": "required",
        "type": "boolean",
        "default": "false",
        "description": "Invalid (validity.valueMissing) while off, so a form will not submit until it is on. A form reset returns it to its markup state, an ancestor <fieldset disabled> disables it, and a <label for> naming it toggles it."
      },
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "checked",
        "type": "boolean",
        "default": "false",
        "description": "Whether the switch is on. Reflected; updated by taps, drags and keyboard toggles."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "default": "false",
        "description": "Disables the switch: dimmed, removed from the tab order, ignores pointer input."
      },
      {
        "name": "size",
        "type": "'small' | 'medium' | 'large'",
        "default": "medium",
        "description": "Track geometry: 50x28 / 62x34 / 74x40 px. The sm / md / lg aliases are accepted."
      },
      {
        "name": "value",
        "type": "string",
        "default": "on",
        "description": "The form value submitted while on (nothing is submitted when off)."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Form field name used on submission (native form association through ElementInternals)."
      },
      {
        "name": "variant",
        "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
        "default": "theme accent",
        "description": "The \"on\" track hue, resolved through theme tokens. Explicit variants also pair the thumb foreground with the variant's on-color."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Explicit accessible name mapped to the inner input's aria-label; overrides the slotted text for assistive technology."
      }
    ],
    "properties": [
      {
        "name": "checked",
        "type": "boolean",
        "description": "Gets/sets the on state (reflects the attribute)."
      },
      {
        "name": "value",
        "type": "string",
        "description": "Gets or sets the submitted form value. Default: \"on\"."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?: FocusOptions): void",
        "description": "Moves focus to the hidden native input."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "events": [
      {
        "name": "change",
        "detail": "null",
        "description": "Fired when a user interaction (tap, drag release, or Space/Enter) actually changes the state. Composed and bubbling; not fired for programmatic changes or drags that settle back."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "The visible label text next to the track."
      }
    ],
    "parts": [
      {
        "name": "wrap",
        "description": "The <label> row wrapping track and text."
      },
      {
        "name": "input",
        "description": "The visually-hidden native checkbox with role=\"switch\"."
      },
      {
        "name": "track",
        "description": "The capsule drag surface the canvas paints behind."
      },
      {
        "name": "droplet",
        "description": "The canvas the track and thumb bodies are painted on (from the DropletElement base)."
      }
    ],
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
  },
  {
    "tag": "droplet-textarea",
    "group": "Forms",
    "summary": "A multi-line text field on a soft-body surface that auto-grows between a min and max height while the membrane follows, rippling at the caret as you type.",
    "description": "Wraps a real native <textarea> over the canvas-painted soft body. The control auto-sizes to its content (capped by --droplet-textarea-max-height) and a private ResizeObserver keeps the physics shape in sync. Caret position is measured with a hidden layout mirror that replicates font, width, padding, wrapping and direction, so the ripple lands on the caret even across wrapped lines and in RTL. Form-associated via ElementInternals.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "value",
        "type": "string",
        "default": "\"\"",
        "description": "The text value. Setting the attribute replaces the content, updates the form value and re-fits the height."
      },
      {
        "name": "placeholder",
        "type": "string",
        "description": "Hint text shown while empty, rendered in the muted text token color."
      },
      {
        "name": "rows",
        "type": "number",
        "description": "Initial native rows hint for the inner textarea (auto-sizing still grows it with content)."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name for the field, mapped to aria-label on the inner native textarea."
      },
      {
        "name": "name",
        "type": "string",
        "description": "Form field name used on submission (native form association through ElementInternals)."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "default": "false",
        "description": "Disables the inner textarea, removes it from the tab order and paints the surface with the platinum token."
      },
      {
        "name": "readonly",
        "type": "boolean",
        "default": "false",
        "description": "Makes the inner textarea read-only while keeping it focusable."
      },
      {
        "name": "autocomplete",
        "type": "string",
        "description": "Forwarded to the inner textarea's autocomplete (ignored while no-autofill is set)."
      },
      {
        "name": "no-autofill",
        "type": "boolean",
        "default": "false",
        "description": "Suppresses autofill: sets autocomplete=\"off\", disables autocorrect/autocapitalize/spellcheck and sets the opt-out attributes common password managers respect."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Size scale (host width 280 / 320 / 380; min-height 76 / 96 / 124). The sm/md/lg aliases are accepted and canonicalized in place, including on dynamic changes."
      },
      {
        "name": "required",
        "type": "boolean",
        "description": "Forwarded to the inner native control and enforced through constraint validation (validity, checkValidity(), :invalid, :state(user-invalid)). An empty field is valueMissing."
      },
      {
        "name": "minlength",
        "type": "number",
        "description": "Forwarded to the inner native control and enforced through constraint validation (validity, checkValidity(), :invalid, :state(user-invalid)). Shorter user-entered text is tooShort."
      },
      {
        "name": "maxlength",
        "type": "number",
        "description": "Forwarded to the inner native control and enforced through constraint validation (validity, checkValidity(), :invalid, :state(user-invalid)). The inner textarea stops accepting text past this length."
      },
      {
        "name": "inputmode",
        "type": "string",
        "description": "Virtual keyboard hint, forwarded to the inner textarea."
      },
      {
        "name": "enterkeyhint",
        "type": "string",
        "description": "Label hint for the virtual keyboard Enter key, forwarded to the inner textarea."
      }
    ],
    "events": [
      {
        "name": "input",
        "detail": "null",
        "description": "Re-dispatched from the host as a composed, bubbling CustomEvent on every edit, after the form value updates and the height re-fits."
      },
      {
        "name": "change",
        "detail": "null",
        "description": "Re-dispatched from the host as a composed, bubbling CustomEvent when the value is committed (native change does not cross the shadow boundary)."
      }
    ],
    "slots": [],
    "properties": [
      {
        "name": "value",
        "type": "string",
        "description": "Read/write text value; setting it also updates the submitted form value and re-fits the height."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?: FocusOptions)",
        "description": "Routes programmatic focus into the inner native textarea."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "parts": [
      {
        "name": "droplet",
        "description": "The canvas that paints the soft body, fill, border and focus ring (from the DropletElement base)."
      },
      {
        "name": "textarea",
        "description": "The inner native <textarea>."
      },
      {
        "name": "ring",
        "description": "The forced-colors fallback focus-ring element (transparent otherwise; the real ring is canvas-painted)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-textarea-padding-inline",
        "default": "20px (16px small, 24px large)",
        "description": "Inline padding of the text box."
      },
      {
        "name": "--droplet-textarea-padding-block",
        "default": "16px (13px small, 18px large)",
        "description": "Block padding of the text box."
      },
      {
        "name": "--droplet-textarea-font-size",
        "default": "15.5px (14px small, 16.5px large)",
        "description": "Font size of the field text."
      },
      {
        "name": "--droplet-textarea-radius",
        "default": "18px (15px small, 20px large)",
        "description": "Corner radius of the forced-colors fallback ring (the canvas shape radius is derived from the height)."
      },
      {
        "name": "--droplet-textarea-min-height",
        "default": "96px (76px small, 124px large)",
        "description": "Minimum control height before auto-growing."
      },
      {
        "name": "--droplet-textarea-max-height",
        "default": "240px (200px small, 300px large)",
        "description": "Height cap; past it the content scrolls instead of growing."
      },
      {
        "name": "--droplet-fill",
        "default": "var(--droplet-color-background-muted, #F4F5F7)",
        "description": "Resting surface fill read by the canvas at paint time; flips with the theme. Focus paints var(--droplet-color-background-surface), disabled paints var(--droplet-color-background-neutral)."
      },
      {
        "name": "--droplet-label",
        "default": "var(--droplet-color-foreground-default, #1F2430)",
        "description": "Text color of the field. Placeholder uses var(--droplet-color-foreground-muted)."
      },
      {
        "name": "--droplet-accent",
        "default": "var(--droplet-color-background-accent, #0077CC)",
        "description": "Focused border and ring hue; retint per subtree via <droplet-theme accent>."
      },
      {
        "name": "--droplet-ring",
        "default": "var(--droplet-accent, var(--droplet-color-border-focus, #0077CC))",
        "description": "Focus ring color painted on the canvas (softened with color-mix)."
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
        "description": "Moves focus into / out of the field (host focus is delegated to the inner textarea); focus pops the membrane and shows the ring."
      },
      {
        "keys": "Printable keys, Enter, Backspace, Delete",
        "description": "Native multi-line editing; each edit re-fits the height and ripples the membrane at the caret, wrap- and RTL-aware."
      },
      {
        "keys": "Arrow keys / Home / End / PageUp / PageDown",
        "description": "Native caret movement and scrolling inside the field, honoring the text direction."
      }
    ],
    "examples": [
      {
        "title": "Auto-growing notes field",
        "code": "<droplet-textarea label=\"Notes\" placeholder=\"Notes\" rows=\"4\"></droplet-textarea>"
      },
      {
        "title": "Capped height with a custom max",
        "code": "<droplet-textarea size=\"large\" label=\"Feedback\" name=\"feedback\" no-autofill\n  style=\"--droplet-textarea-max-height: 220px\"></droplet-textarea>"
      },
      {
        "title": "RTL textarea (caret ripple mirrors)",
        "code": "<div dir=\"rtl\">\n  <droplet-textarea label=\"הערות\" placeholder=\"הערות\" rows=\"3\"></droplet-textarea>\n</div>"
      }
    ]
  },
  {
    "tag": "droplet-alert",
    "group": "Feedback",
    "summary": "A callout banner on a soft-body surface with four tones and an optional dismiss button.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "tone",
        "type": "\"info\" | \"success\" | \"warning\" | \"danger\"",
        "default": "info",
        "description": "Picks the icon and its hue (azure / mint / amber / rose tokens)."
      },
      {
        "name": "dismissible",
        "type": "boolean",
        "description": "Shows a ✕ that fires `dismiss` and removes the alert."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Density scale."
      }
    ],
    "properties": [],
    "methods": [
      {
        "signature": "shake()",
        "description": "A quick left-right shake."
      },
      {
        "signature": "dismiss()",
        "description": "Fires `dismiss`, fades out and removes the element."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "events": [
      {
        "name": "dismiss",
        "detail": "-",
        "description": "Fires when the alert is dismissed (composed, bubbles)."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "The alert body (a <strong> first line reads as a title)."
      }
    ],
    "parts": [
      {
        "name": "box",
        "description": "The banner layout box (role=\"alert\")."
      },
      {
        "name": "close",
        "description": "The dismiss button."
      },
      {
        "name": "droplet",
        "description": "The canvas (from the DropletElement base)."
      }
    ],
    "cssProperties": [
      {
        "name": "--tone",
        "description": "The tone hue (set by the tone attribute)."
      },
      {
        "name": "--droplet-fill",
        "description": "Banner surface (defaults through the surface token)."
      },
      {
        "name": "--droplet-alert-radius",
        "default": "16px",
        "description": "Corner radius (also shapes the membrane)."
      },
      {
        "name": "--droplet-alert-border",
        "description": "Edge color, a stronger wash of the tone by default."
      },
      {
        "name": "--droplet-alert-icon",
        "default": "22px",
        "description": "Tone icon size."
      },
      {
        "name": "--droplet-alert-close",
        "default": "24px",
        "description": "Dismiss button size."
      },
      {
        "name": "--droplet-alert-gap",
        "default": "12px",
        "description": "Gap between icon, body and dismiss."
      },
      {
        "name": "--droplet-alert-padding-block",
        "default": "15px",
        "description": "Vertical padding."
      },
      {
        "name": "--droplet-alert-padding-inline",
        "default": "16px",
        "description": "Horizontal padding."
      }
    ],
    "keyboard": [
      {
        "keys": "Tab",
        "description": "Reaches the dismiss button when dismissible."
      }
    ],
    "examples": [
      {
        "code": "<droplet-alert tone=\"success\"><strong>Saved!</strong> Your changes are live.</droplet-alert>\n<droplet-alert tone=\"danger\" dismissible>Something broke.</droplet-alert>"
      }
    ]
  },
  {
    "tag": "droplet-badge",
    "group": "Feedback",
    "summary": "A small soft-body badge, tag, or status pill that pops whenever its text changes.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "variant",
        "type": "palette name",
        "default": "theme accent",
        "description": "Fill/label pair through the theme tokens; explicit variants use their paired on-color."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Pill scale (20 / 24 / 30px tall)."
      },
      {
        "name": "outline",
        "type": "boolean",
        "description": "Hollow variant: a transparent fill with the variant color as the rim and the label in the neutral text color. Handy for showing unselected options alongside a filled current one."
      },
      {
        "name": "shape",
        "type": "\"pill\" | \"square\"",
        "default": "pill",
        "description": "Membrane silhouette. \"square\" swaps the pill for a smaller rounded-rectangle radius (0.32 × height, matching droplet-icon-button's default square); any other value (or none) keeps the full pill. Observed live — changing it reshapes the membrane in place."
      },
      {
        "name": "instant",
        "type": "boolean",
        "description": "Skips the fill-color crossfade, applying a new variant immediately. Handy for badges whose selection swaps rapidly (e.g. driven by scroll)."
      },
      {
        "name": "live",
        "type": "boolean",
        "description": "Adds role=\"status\" + aria-live=\"polite\" so count changes are announced."
      },
      {
        "name": "squish",
        "type": "boolean",
        "description": "Springs on a pointer press like droplet-button, and on Enter or Space while the badge has focus (give it a tabindex); Space never scrolls the page and a held key doesn't retrigger. It adds no role and fires no click, since a badge isn't a button: a press on a slotted link or button still reaches it. Also a squish property."
      }
    ],
    "properties": [],
    "methods": [
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "events": [],
    "slots": [
      {
        "name": "(default)",
        "description": "The badge content (count or short text)."
      }
    ],
    "parts": [
      {
        "name": "badge",
        "description": "The pill content span."
      },
      {
        "name": "droplet",
        "description": "The canvas (from the DropletElement base)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-fill",
        "description": "Pill fill (set by variant)."
      },
      {
        "name": "--droplet-label",
        "description": "Text color (set by variant)."
      },
      {
        "name": "--droplet-badge-radius",
        "default": "999px (pill); 8px for shape=\"square\"",
        "description": "Corner radius of the painted pill (a plain-px value overrides the shape)."
      },
      {
        "name": "--droplet-ring-alpha",
        "default": "0.5",
        "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
      }
    ],
    "keyboard": [],
    "examples": [
      {
        "code": "<droplet-badge variant=\"rose\" live>3</droplet-badge>\n<droplet-badge variant=\"mint\">Live</droplet-badge>"
      }
    ]
  },
  {
    "tag": "droplet-progress",
    "group": "Feedback",
    "summary": "A progress bar with a soft-body fill whose leading edge wobbles as it advances; indeterminate mode sends a blob bouncing wall to wall.",
    "description": "Proper progressbar ARIA (valuemin/max/now, valuetext while indeterminate). The fill grows from the inline-start edge, so it mirrors on RTL pages. Reduced motion swaps the traveling blob for a calm static one.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "value",
        "type": "number",
        "default": "0",
        "description": "Current value."
      },
      {
        "name": "max",
        "type": "number",
        "default": "100",
        "description": "Maximum value."
      },
      {
        "name": "indeterminate",
        "type": "boolean",
        "description": "Busy-without-a-value mode: a soft blob travels the track."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Track geometry (10 / 14 / 18px tall)."
      },
      {
        "name": "variant",
        "type": "palette name",
        "description": "Accent hue for the fill."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name for the progressbar."
      }
    ],
    "properties": [
      {
        "name": "value",
        "type": "number",
        "description": "Get or set the current value."
      },
      {
        "name": "indeterminate",
        "type": "boolean",
        "description": "Get or set the busy-without-a-value state."
      }
    ],
    "methods": [
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "events": [],
    "slots": [],
    "parts": [
      {
        "name": "droplet",
        "description": "The canvas (from the DropletElement base)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-track",
        "description": "Track base color (defaults through the platinum token)."
      },
      {
        "name": "--droplet-accent",
        "description": "Fill color (defaults through the accent token)."
      }
    ],
    "keyboard": [],
    "examples": [
      {
        "code": "<droplet-progress value=\"60\"></droplet-progress>\n<droplet-progress indeterminate variant=\"mint\"></droplet-progress>"
      }
    ]
  },
  {
    "tag": "droplet-skeleton",
    "group": "Feedback",
    "summary": "A loading placeholder that gently breathes: a soft-body wobble instead of a shimmer.",
    "description": "Each instance randomizes its sweep phase and speed so a page of skeletons never pulses in lock-step. role=\"status\" with aria-busy.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "shape",
        "type": "\"line\" | \"rect\" | \"circle\"",
        "default": "line",
        "description": "Preset sizes; any width/height set inline wins."
      }
    ],
    "properties": [],
    "methods": [
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "events": [],
    "slots": [],
    "parts": [
      {
        "name": "droplet",
        "description": "The canvas (from the DropletElement base)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-fill",
        "description": "Placeholder fill (defaults through the platinum token, so it dims in dark mode)."
      }
    ],
    "keyboard": [],
    "examples": [
      {
        "code": "<droplet-skeleton style=\"width: 220px; height: 16px\"></droplet-skeleton>\n<droplet-skeleton shape=\"circle\" style=\"width: 44px; height: 44px\"></droplet-skeleton>"
      }
    ]
  },
  {
    "tag": "droplet-spinner",
    "group": "Feedback",
    "summary": "Loading indicators with a soft-body soul: a gooey blob gliding between three dots, or a living blob that morphs and spins.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; a liquid, plasma, or gas blob ripples at rest, dots never do)",
        "description": "Resting motion. \"none\" stills the resting ripple of a type=\"blob\" spinner (the dots have no resting motion); unset leaves the feel in charge. Plasma’s ripple throws off an occasional flare, a bulge that launches a small rim wave, and gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab, and at most 12 controls on a page ripple at once."
      },
      {
        "name": "type",
        "type": "\"blob\" | \"dots\"",
        "default": "dots",
        "description": "The spinner flavor."
      },
      {
        "name": "variant",
        "type": "palette name",
        "default": "theme accent",
        "description": "Fill hue through the theme tokens."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Spinner scale."
      },
      {
        "name": "label",
        "type": "string",
        "default": "Loading",
        "description": "Accessible name (role=\"status\")."
      }
    ],
    "properties": [],
    "methods": [
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion. It does nothing with type=\"dots\", which renders as SVG."
      }
    ],
    "events": [],
    "slots": [],
    "parts": [
      {
        "name": "droplet",
        "description": "The canvas (blob type) (from the DropletElement base)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-fill",
        "description": "Blob / dots fill (set by variant)."
      }
    ],
    "keyboard": [],
    "examples": [
      {
        "code": "<droplet-spinner></droplet-spinner>\n<droplet-spinner type=\"blob\" variant=\"mint\"></droplet-spinner>"
      }
    ]
  },
  {
    "tag": "droplet-toaster",
    "group": "Feedback",
    "summary": "Bubbly toast notifications that pop in from the inline-end and drift away — usually driven through the dropletToast() helper.",
    "description": "dropletToast(message, { tone, duration }) creates a shared <droplet-toaster> on <body> automatically; place one yourself to control stacking. The rail is an aria-live region and every toast carries a spoken tone prefix, so tone is never color-only. Each toast has a keyboard-reachable dismiss button and also dismisses on click or after its duration.",
    "attributes": [
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Rendering budget read from the element or the closest data-droplet-quality scope. Reported in Phase 1; nothing acts on it in this component yet."
      },
      {
        "name": "position",
        "type": "\"top\" | \"bottom\"",
        "default": "top",
        "description": "Which edge the stack grows from (logical inline-end side; mirrors in RTL)."
      }
    ],
    "properties": [],
    "methods": [
      {
        "signature": "push(message, { tone = \"info\", duration = 3500 })",
        "description": "Adds a toast; returns its element. duration 0 keeps it until dismissed. Also available globally as dropletToast(message, options)."
      }
    ],
    "events": [],
    "slots": [],
    "parts": [
      {
        "name": "toast",
        "description": "One toast pill."
      },
      {
        "name": "dot",
        "description": "The tone dot inside a toast."
      },
      {
        "name": "close",
        "description": "The dismiss button inside a toast."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-toast-radius",
        "default": "999px",
        "description": "Toast pill corner radius."
      },
      {
        "name": "--droplet-toast-font-size",
        "default": "14px",
        "description": "Toast text size."
      }
    ],
    "keyboard": [
      {
        "keys": "Tab, Enter / Space",
        "description": "Reaches and activates a toast's dismiss button."
      }
    ],
    "examples": [
      {
        "title": "Fire a toast",
        "code": "<droplet-button onclick=\"dropletToast('Saved!', { tone: 'success' })\">Toast</droplet-button>"
      }
    ]
  },
  {
    "tag": "droplet-accordion",
    "group": "Surfaces",
    "summary": "Groups <droplet-collapsible> items; `single` mode bounces the others closed when one opens.",
    "attributes": [
      {
        "name": "single",
        "type": "boolean",
        "description": "Allow at most one open item."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "description": "Propagates to child collapsibles that haven't set their own."
      }
    ],
    "properties": [],
    "methods": [
      {
        "signature": "focus(options?)",
        "description": "Focuses the first item."
      }
    ],
    "events": [
      {
        "name": "toggle",
        "detail": "-",
        "description": "Bubbles up from child collapsibles."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "<droplet-collapsible> items."
      }
    ],
    "parts": [],
    "cssProperties": [
      {
        "name": "--droplet-accordion-radius",
        "default": "12px",
        "description": "Corner radius of the grouped items."
      }
    ],
    "keyboard": [],
    "examples": [
      {
        "code": "<droplet-accordion single>\n  <droplet-collapsible open><span slot=\"header\">Motion</span>Soft and contained.</droplet-collapsible>\n  <droplet-collapsible><span slot=\"header\">Forms</span>Native and composed.</droplet-collapsible>\n</droplet-accordion>"
      }
    ]
  },
  {
    "tag": "droplet-card",
    "group": "Surfaces",
    "summary": "A soft-body surface container; add `squish` to make it press in like a soft cushion and act as a button.",
    "attributes": [
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the card with any CSS color the browser understands (#beef69, oklch(), named colors). Text on it turns white or near-black, whichever has the stronger contrast. Anything that is not a color is ignored with one console warning."
      },
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "squish",
        "type": "boolean",
        "description": "Pressable mode: tabindex=0 + role=\"button\", pointer presses dent the surface, Enter/Space activates with a composed click."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Padding / radius / type scale."
      }
    ],
    "properties": [],
    "methods": [
      {
        "signature": "focus(options?)",
        "description": "Focuses the card surface (squish mode)."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "events": [
      {
        "name": "click",
        "detail": "-",
        "description": "In squish mode: a pointer tap, or a keyboard activation (Enter on keydown, Space on keyup)."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "Card content."
      }
    ],
    "parts": [
      {
        "name": "card",
        "description": "The padded content box."
      },
      {
        "name": "droplet",
        "description": "The canvas (from the DropletElement base)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-fill",
        "description": "Card surface (defaults through the surface token)."
      },
      {
        "name": "--droplet-radius",
        "default": "22px",
        "description": "Corner radius (also shapes the membrane)."
      },
      {
        "name": "--droplet-card-padding-block",
        "default": "22px",
        "description": "Vertical padding."
      },
      {
        "name": "--droplet-card-padding-inline",
        "default": "24px",
        "description": "Horizontal padding."
      },
      {
        "name": "--droplet-ring-alpha",
        "default": "0.5",
        "description": "Opacity of a squish card's canvas focus ring, 0–1 or a percentage; inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, the same legacy-first read every token uses."
      }
    ],
    "keyboard": [
      {
        "keys": "Enter / Space",
        "description": "Squish mode: the surface squishes while a key is held; Enter activates on keydown and Space on keyup."
      }
    ],
    "examples": [
      {
        "code": "<droplet-card style=\"max-width: 360px\"><h3>Title</h3><p>Cards keep their soft body under the content.</p></droplet-card>"
      },
      {
        "title": "Pressable",
        "code": "<droplet-card squish style=\"max-width: 240px\">Tap me</droplet-card>"
      }
    ]
  },
  {
    "tag": "droplet-chip",
    "group": "Surfaces",
    "summary": "A small soft-body capsule: static label, toggleable filter, or removable tag.",
    "description": "Selecting bulges the membrane out and crossfades the fill toward the accent; removing fires a cancelable `remove` event, then collapses the chip's width so neighbors slide in organically.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "selectable",
        "type": "boolean",
        "description": "Makes the chip a toggle button (aria-pressed)."
      },
      {
        "name": "selected",
        "type": "boolean",
        "description": "The toggle state."
      },
      {
        "name": "removable",
        "type": "boolean",
        "description": "Adds the ✕ remove button."
      },
      {
        "name": "variant",
        "type": "palette name",
        "default": "accent",
        "description": "The selected fill hue."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the control with any CSS color the browser understands, such as #beef69, oklch(), or a named color. It overrides intent and variant. The label or mark on it turns white or near-black, whichever has the stronger contrast. A value that is not a color is ignored with one console warning."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Capsule scale (30 / 36 / 42px tall)."
      },
      {
        "name": "shape",
        "type": "\"pill\" | \"square\"",
        "default": "pill",
        "description": "Membrane silhouette. \"square\" swaps the pill for a smaller rounded-rectangle radius (matching droplet-button and droplet-badge); any other value (or none) keeps the full pill. Observed live."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Disables all interaction."
      }
    ],
    "properties": [
      {
        "name": "selected",
        "type": "boolean",
        "description": "Get or set the toggle state."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?)",
        "description": "Focuses the chip's main (or remove) button."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "events": [
      {
        "name": "change",
        "detail": "-",
        "description": "Fires when the selection toggles."
      },
      {
        "name": "remove",
        "detail": "-",
        "description": "Cancelable; preventDefault() keeps the chip in the DOM."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "The chip label."
      }
    ],
    "parts": [
      {
        "name": "chip",
        "description": "The capsule layout."
      },
      {
        "name": "main",
        "description": "The label / toggle button."
      },
      {
        "name": "remove",
        "description": "The ✕ button."
      },
      {
        "name": "droplet",
        "description": "The canvas (from the DropletElement base)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-fill",
        "description": "Resting fill (platinum token)."
      },
      {
        "name": "--droplet-on",
        "description": "Selected fill (accent token, or the variant hue)."
      },
      {
        "name": "--droplet-label",
        "description": "Resting label color."
      },
      {
        "name": "--droplet-label-on",
        "description": "Selected label color."
      },
      {
        "name": "--droplet-chip-radius",
        "default": "999px (pill); 9-13px for shape=\"square\"",
        "description": "Corner radius of the painted chip (a plain-px value overrides the shape)."
      },
      {
        "name": "--droplet-ring-alpha",
        "default": "0.5",
        "description": "Opacity of a selected chip's canvas focus ring, 0–1 or a percentage (an unselected chip's ring stays opaque for 3:1 contrast); inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, the same legacy-first read every token uses."
      }
    ],
    "keyboard": [
      {
        "keys": "Enter / Space",
        "description": "Toggles a selectable chip."
      }
    ],
    "examples": [
      {
        "code": "<droplet-chip>Design</droplet-chip>\n<droplet-chip selectable selected variant=\"mint\">Filter</droplet-chip>\n<droplet-chip removable>Dismiss me</droplet-chip>"
      }
    ]
  },
  {
    "tag": "droplet-collapsible",
    "group": "Surfaces",
    "summary": "A bouncy disclosure section: a header button springs its panel open and closed.",
    "description": "Proper disclosure semantics (aria-expanded, aria-controls, a named region) and exactly one `toggle` event per real state change. The chevron mirrors in RTL.",
    "attributes": [
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Rendering budget read from the element or the closest data-droplet-quality scope. Reported in Phase 1; nothing acts on it in this component yet."
      },
      {
        "name": "open",
        "type": "boolean",
        "description": "The expanded state (reflected)."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Density scale."
      }
    ],
    "properties": [
      {
        "name": "open",
        "type": "boolean",
        "description": "Get or set the expanded state."
      }
    ],
    "methods": [
      {
        "signature": "toggle(force?)",
        "description": "Flips (or forces) the open state; fires toggle only on a real change."
      },
      {
        "signature": "focus(options?)",
        "description": "Focuses the header button."
      }
    ],
    "events": [
      {
        "name": "toggle",
        "detail": "-",
        "description": "Fires once per open/close change."
      }
    ],
    "slots": [
      {
        "name": "header",
        "description": "The header label."
      },
      {
        "name": "(default)",
        "description": "The collapsible content."
      }
    ],
    "parts": [
      {
        "name": "header",
        "description": "The header button."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-collapsible-padding-block",
        "default": "13px",
        "description": "Header vertical padding."
      },
      {
        "name": "--droplet-collapsible-padding-inline",
        "default": "14px",
        "description": "Header horizontal padding."
      },
      {
        "name": "--droplet-collapsible-radius",
        "default": "12px",
        "description": "Header corner radius."
      }
    ],
    "keyboard": [
      {
        "keys": "Enter / Space",
        "description": "Toggles the section."
      }
    ],
    "examples": [
      {
        "code": "<droplet-collapsible open>\n  <span slot=\"header\">What moves?</span>\n  The surface, not the text.\n</droplet-collapsible>"
      }
    ]
  },
  {
    "tag": "droplet-divider",
    "group": "Surfaces",
    "summary": "A hairline separator: horizontal, vertical, or labeled.",
    "attributes": [
      {
        "name": "direction",
        "type": "\"vertical\"",
        "description": "A column rule instead of a row rule."
      },
      {
        "name": "content",
        "type": "string",
        "default": "(text content)",
        "description": "The label; falls back to slotted text."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Label type scale."
      }
    ],
    "properties": [
      {
        "name": "content",
        "type": "string",
        "description": "Read-only resolved visible text (the content attribute, else slotted text)."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Alias of content (kept for compatibility; label means the aria-label on other components)."
      }
    ],
    "methods": [],
    "events": [],
    "slots": [
      {
        "name": "(default)",
        "description": "Optional label, text or markup; it updates live, and the content attribute replaces it."
      }
    ],
    "parts": [],
    "cssProperties": [
      {
        "name": "--droplet-divider",
        "description": "Line color (line token)."
      },
      {
        "name": "--droplet-divider-font-size",
        "default": "12px",
        "description": "Label font size."
      },
      {
        "name": "--droplet-divider-gap",
        "default": "14px",
        "description": "Gap between line and label."
      }
    ],
    "keyboard": [],
    "examples": [
      {
        "title": "Horizontal rule",
        "code": "<div style=\"width: 260px; display: grid; gap: 14px\">\n  Above the line\n  <droplet-divider></droplet-divider>\n  Below the line\n</div>"
      },
      {
        "title": "Labeled",
        "code": "<div style=\"width: 260px\">\n  <droplet-divider>or</droplet-divider>\n</div>"
      },
      {
        "title": "Vertical",
        "code": "<div style=\"display: flex; align-items: center; gap: 14px; height: 44px\">\n  Left\n  <droplet-divider direction=\"vertical\"></droplet-divider>\n  Right\n</div>"
      }
    ]
  },
  {
    "tag": "droplet-kbd",
    "group": "Surfaces",
    "summary": "A soft-body keyboard key: poke it, or bind it to a real key so it depresses whenever that key is held.",
    "attributes": [
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      },
      {
        "name": "key",
        "type": "key name",
        "description": "Mirrors this physical key document-wide (e.g. key=\"k\", key=\"Meta\", key=\"Meta+k\"). Stays still while the visitor types in a field, with Ctrl, Alt, or Meta held that the value doesn't name, or inside data-droplet-shortcuts=\"off\"."
      },
      {
        "name": "decorative",
        "type": "boolean",
        "description": "Display-only hint: no button role and no tab stop, so the cap can sit inside a real button whose accessible name keeps the key text."
      },
      {
        "name": "tabindex",
        "type": "number",
        "description": "A non-decorative keycap is a Tab stop by default. An authored value is kept, and setting decorative leaves it in place. jelly-kbd resets it to 0 and strips it when decorative, as Jelly UI did."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Cap scale (24 / 28 / 34px tall)."
      }
    ],
    "properties": [],
    "methods": [
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "events": [
      {
        "name": "click",
        "description": "Fires when a non-decorative keycap is activated from the keyboard: Enter on keydown, Space on keyup. A pointer click on the host is the ordinary native event.",
        "detail": "None — a native MouseEvent, not a CustomEvent."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "The key legend."
      }
    ],
    "parts": [
      {
        "name": "cap",
        "description": "The keycap (travels down 2px while pressed)."
      },
      {
        "name": "droplet",
        "description": "The canvas (from the DropletElement base)."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-fill",
        "description": "Cap fill (platinum token)."
      },
      {
        "name": "--droplet-label",
        "description": "Legend color."
      },
      {
        "name": "--droplet-ring-alpha",
        "default": "0.5",
        "description": "Opacity of the canvas focus ring, 0–1 or a percentage. It is inherited, so one value on :root or a container covers every control inside it. A --jelly-ring-alpha set higher up still wins over a scoped --droplet-ring-alpha, by the legacy-first read every token uses."
      }
    ],
    "keyboard": [
      {
        "keys": "Enter / Space",
        "description": "Depresses the focused cap."
      },
      {
        "keys": "(bound key)",
        "description": "With key=\"…\", holding that key anywhere presses the cap. Put data-droplet-shortcuts=\"off\" on any ancestor (the closest one wins) to silence it (WCAG 2.1.4)."
      }
    ],
    "examples": [
      {
        "code": "<droplet-kbd key=\"Meta\">⌘</droplet-kbd><droplet-kbd key=\"Meta+k\">K</droplet-kbd>"
      }
    ]
  },
  {
    "tag": "droplet-snippet",
    "group": "Surfaces",
    "summary": "Short copyable text (a command, a key, a color value, a link) in a soft-body box with a built-in copy button.",
    "attributes": [
      {
        "name": "value",
        "type": "string",
        "description": "The text a copy writes when it should differ from what is shown. Unset, the snippet copies its shown text: trimmed with runs of whitespace collapsed on one line, exactly as authored under multiline."
      },
      {
        "name": "multiline",
        "type": "boolean",
        "description": "Keeps line breaks and spacing as authored, and lets long content scroll both ways up to --droplet-snippet-max-height. Without it the text is one line that scrolls sideways when it overflows."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Disables the copy button and copy(), dimming only the button; the text stays readable and selectable."
      },
      {
        "name": "label",
        "type": "string",
        "default": "\"Copy\"",
        "description": "Accessible name of the copy button; wins over a host aria-label, which is forwarded to the button otherwise."
      },
      {
        "name": "copied-label",
        "type": "string",
        "default": "\"Copied\"",
        "description": "Announced to screen readers after a successful copy, through a polite status region. Set it and failed-label to translate the snippet."
      },
      {
        "name": "failed-label",
        "type": "string",
        "default": "\"Couldn’t copy\"",
        "description": "Announced when the clipboard refuses the write; the button shows an error mark for the moment instead of the check mark."
      },
      {
        "name": "text-label",
        "type": "string",
        "default": "the start of the text",
        "description": "Accessible name of the text area while its content overflows, when it becomes a scrollable region with a Tab stop. Unset, the region is named by its first 80 characters; set it to translate or shorten that."
      },
      {
        "name": "dir",
        "type": "\"ltr\" | \"rtl\" | \"auto\"",
        "description": "The global HTML attribute, observed so a direction change on the snippet itself moves the painted button with the real one. The button always sits at the inline end, and the text keeps whatever direction its content has."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Text size, padding, radius, and button size (12.5 / 14 / 15.5px text)."
      },
      {
        "name": "variant",
        "type": "\"azure\" | \"white\" | \"rose\" | \"amber\" | \"mint\" | \"platinum\" | \"graphite\"",
        "default": "theme surface",
        "description": "Fill/label color pair through the theme tokens. Omitting variant, intent, and color paints the theme surface with the default text color, like a card."
      },
      {
        "name": "intent",
        "type": "\"accent\" | \"neutral\" | \"info\" | \"success\" | \"warning\" | \"danger\" | \"highlight\"",
        "description": "The color role, mapped onto the theme hues: danger is rose, success is mint, warning is amber, info is azure, and highlight is a clear highlighter yellow. It overrides variant. It never implies an ARIA role."
      },
      {
        "name": "color",
        "type": "string (any CSS color)",
        "description": "Fills the card with any CSS color the browser understands (#beef69, oklch(), named colors). Text on it turns white or near-black, whichever has the stronger contrast. Anything that is not a color is ignored with one console warning."
      },
      {
        "name": "feel",
        "type": "string (a registered feel preset name; \"gel\", \"solid\", \"liquid\", \"goo\", \"plasma\", and \"gas\" are built in)",
        "default": "gel, or the nearest data-droplet-feel scope",
        "description": "The feel preset that drives the soft body. Gel is jello: it rings about twice after a press. Solid is a gummy bear: a firm press dents it a little, and it comes straight back. Inherits from the closest ancestor that carries data-droplet-feel, and the element attribute wins. An unknown name falls back to gel with one console warning per name. Register a new feel with registerPreset('feel', name, record)."
      },
      {
        "name": "quality",
        "type": "\"low\" | \"medium\" | \"high\" (accepts \"lo\" | \"med\" | \"md\" | \"hi\", canonicalized on connect)",
        "default": "medium, or the nearest data-droplet-quality scope",
        "description": "Caps the cost of the physics. low limits the membrane to 120 samples and 2 normal-blend passes. Inherits from the closest ancestor that carries data-droplet-quality, and the element attribute wins."
      },
      {
        "name": "material",
        "type": "string (a registered material preset; \"matte\", \"gloss\", \"smoked\", and \"lagoon\" are built in, and \"glass\" names one of the last two)",
        "default": "matte, or the nearest data-droplet-material scope",
        "description": "Sets how the surface takes light. matte is the default: it paints its fill unchanged until the page sets lights, then shades softly toward them. gloss adds a wet sheen and a rim on the lit edge, and it lights itself from above when the page sets no lights. clear, smoked, and lagoon are glass: clear bends the light at its edge and has no frost, smoked is dark frosted glass with light text, and lagoon is light frosted glass with dark text. glass is clear in both modes. Lights come from setLights() in the root import or from a data-droplet-light direction. An unknown name paints as matte with one console warning per name. Over a registered backdrop, glass in the same data-droplet-glass-group container merges with near glass at the same depth. Glass on the CSS path does not merge. Glass with no registered backdrop does not bend the page behind it, and smoked and lagoon blur it. In Firefox, add data-droplet-glass-source to each element that the glass must bend. In Chromium, call setGlassRefraction(true) from droplet-ui/backdrop. Safari does not bend the page."
      },
      {
        "name": "gloss",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Material knob. How sharp the sheen of a lit material is. A low value is a broad wet glow, and a high value is a tighter highlight. On glass, it also sets the strength of the rim, the specular highlight, and the glow at the edge. 0.5 keeps the material preset's setting, and 1 is the sharpest. A jelly-* tag ignores it."
      },
      {
        "name": "clarity",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How clear the glass is. It sets the density of the fill and of the glow from within. 0 is the densest fill, 0.5 keeps the preset's setting, and 1 is the clearest. With the default contrast, the fill never thins below the density that keeps text readable. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "refraction",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How far the glass bends the page behind it. 0 barely bends it, 0.5 keeps the preset's setting, and 1 bends it twice as far. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "frost",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How much the glass blurs the page behind it. 0 is almost clear, 0.5 keeps the preset's setting, and 1 blurs it four times as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "tint-strength",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. How strongly the fill color tints the glass. The hue comes from color or the palette accent. 0 is almost no tint, 0.5 keeps the preset's setting, and 1 tints it twice as much. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "bezel",
        "type": "number (0–1)",
        "default": "unset (the material preset's setting)",
        "description": "Glass knob. The width of the curved edge that bends the light. 0 is almost no edge, 0.5 keeps the preset's setting, and 1 is twice as wide. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "contrast",
        "type": "\"none\" | \"halo\"",
        "default": "unset (protected)",
        "description": "On glass, the fill thickens when it must to keep the label readable. The label ink changes between light and dark with what is behind the glass. \"halo\" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. \"none\" stops the protection for this control. The ink changes for both values. Matte and gloss ignore it, and so does a jelly-* tag."
      },
      {
        "name": "softness",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far the surface moves under a press or a passing rim wave. 0 is almost rigid: a press lands near 4% of gel’s. 0.5 is gel, and 1 moves twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "bounce",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How long the surface wobbles before it settles, and how many times a rim wave rebounds. At 0 it eases back with no overshoot. 0.5 is gel, which rings about twice after a press. 1 rings several times, at a damping ratio near 0.23. A held press keeps its depth at any bounce. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "viscosity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How thick and slow the motion is. It is mostly a tempo: a thick body returns, spins, and drifts slower, and its rim wave travels slower and stops sooner. A held press keeps its depth, and a ripple() keeps its height. 0 is thin and quick, 0.5 is gel, and 1 is thick and slow. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "spread",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How wide a press reaches, how wide the fronts of a rim wave are, and how far they travel. At 0 a press is narrow and its wave stops within one lap. 0.5 is gel, and 1 travels the farthest. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "depth",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. How far a press pushes the substance toward the back of the page. The pressed side recedes, and the body tips toward the pointer. A keyboard press sinks the middle. A gloss sheen slides toward the side that lifts. 0 barely moves it, 0.5 is gel, and 1 moves it twice as far. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (the feel preset's setting, else neutral)",
        "description": "Feel knob. The strength of every push the surface takes, rim waves and the resting ripple included. At 0 every push is barely perceptible (a press lands near 4% of gel’s), and the resting ripple and flares stop. 0.5 is gel, and 1 is about twice as strong. Below 0.5 it also fades the lean of a sliding thumb, the overshoot of a switch, slider, or range thumb, and the pop of a checkbox or radio. The travel itself always completes. Popovers, menus, tooltips, dialogs, and drawers take a separate intensity attribute for their opening overshoot. A value means the same on every control. It replaces the value the feel preset chose for this knob."
      },
      {
        "name": "idle",
        "type": "\"none\"",
        "default": "unset (the feel decides; liquid, plasma, and gas ripple at rest)",
        "description": "Resting motion. \"none\" stops the feel’s resting ripple on this control. When unset, the feel decides. Plasma’s ripple sends an occasional flare: a bulge that launches a small rim wave. Gas’s billow drifts and turns instead of spinning. The ripple also stops under reduced motion, at quality=\"low\", at intensity 0, off screen, and in a hidden tab. At most 12 controls on a page ripple at once."
      }
    ],
    "properties": [
      {
        "name": "value",
        "type": "string",
        "description": "What a copy writes: the value attribute, else the shown text. Setting it reflects to the attribute; setting null removes the override."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Reflects the disabled attribute."
      },
      {
        "name": "multiline",
        "type": "boolean",
        "description": "Reflects the multiline attribute."
      },
      {
        "name": "button",
        "type": "HTMLButtonElement",
        "description": "The inner native copy button (available after first connect)."
      }
    ],
    "methods": [
      {
        "signature": "copy()",
        "description": "Writes value to the clipboard and resolves true on success, false when the clipboard refuses or the snippet is disabled; it never throws. A success also sends a bulge along the box from the button to the far end, the push droplet-input gives a keystroke, on every feel; a box too narrow for it to travel gets one push in the middle instead. Spread and viscosity shape it, intensity fades it below 0.5, and intensity 0, reduced motion, or a refused copy sends none. The promise and the copied event report the clipboard's answer at once, while the bulge is still traveling. Browsers allow the write only in a secure context and, outside Chromium with the clipboard-write permission, during a user activation such as a click, so call it from an event handler. A plain-http page falls back to a selection copy."
      },
      {
        "signature": "focus(options?)",
        "description": "Focuses the copy button."
      },
      {
        "signature": "ripple(at?, strength?)",
        "description": "Sends a wave both ways around the rim from at. at is an angle in radians from the center (0 at the right, clockwise, the top by default) or a viewport point such as a PointerEvent. The fronts meet on the opposite side and rebound, and the feel’s bounce, viscosity, and spread carry them. A press or keyboard activation on a liquid, plasma, or gas control launches one. With no strength, a feel that launches no wave (gel, solid, goo) does not move. Pass a strength to ripple it, as in ripple(undefined, 1). A strength that is not a positive number does nothing. The call does nothing under reduced motion."
      }
    ],
    "events": [
      {
        "name": "copied",
        "detail": "{ text: string }",
        "description": "After a successful copy, with the text written; bubbles and is composed, so a page can show a toast. Not cancelable, and never fired for a failed copy. The name stays clear of the native copy event the browser fires for its own clipboard actions."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "The text to show and copy. A slotted <code>, <pre>, <kbd>, or <samp> takes the snippet’s font."
      }
    ],
    "parts": [
      {
        "name": "text",
        "description": "The scrolling text area; it takes a Tab stop only while its content overflows."
      },
      {
        "name": "button",
        "description": "The inner native copy button."
      },
      {
        "name": "droplet",
        "description": "The canvas (from the DropletElement base)."
      }
    ],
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
  },
  {
    "tag": "droplet-breadcrumbs",
    "group": "Navigation",
    "summary": "A breadcrumb trail built from light-DOM children; the last item is the current page.",
    "description": "Rebuilds automatically when items change. The separator chevron mirrors in RTL and the trail is a labeled <nav> with aria-current on the last crumb.",
    "attributes": [
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Type scale."
      }
    ],
    "properties": [],
    "methods": [
      {
        "signature": "focus(options?)",
        "description": "Focuses the first link."
      }
    ],
    "events": [],
    "slots": [
      {
        "name": "(default)",
        "description": "The crumb sources: <a href> for links, anything else for the current page."
      }
    ],
    "parts": [],
    "cssProperties": [
      {
        "name": "--droplet-breadcrumbs-font-size",
        "default": "13.5px",
        "description": "Crumb font size."
      },
      {
        "name": "--droplet-breadcrumbs-radius",
        "default": "9px",
        "description": "Hover pill radius."
      }
    ],
    "keyboard": [],
    "examples": [
      {
        "code": "<droplet-breadcrumbs>\n  <a href=\"#\">Home</a><a href=\"#\">Library</a><span>Switch</span>\n</droplet-breadcrumbs>"
      }
    ]
  },
  {
    "tag": "droplet-pagination",
    "group": "Navigation",
    "summary": "Page navigation built from soft-body buttons, with a windowed page list and direction-aware arrows.",
    "attributes": [
      {
        "name": "total",
        "type": "number",
        "default": "1",
        "description": "Total page count."
      },
      {
        "name": "page",
        "type": "number",
        "default": "1",
        "description": "The current page (clamped into range)."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "small",
        "description": "Passed to the child buttons."
      }
    ],
    "properties": [
      {
        "name": "page",
        "type": "number",
        "description": "Get or set the current page."
      },
      {
        "name": "total",
        "type": "number",
        "description": "Read-only total."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?)",
        "description": "Focuses the current (or first enabled) page button."
      }
    ],
    "events": [
      {
        "name": "change",
        "detail": "{ page }",
        "description": "Fires when the page changes."
      }
    ],
    "slots": [],
    "parts": [],
    "cssProperties": [
      {
        "name": "--droplet-pagination-gap",
        "default": "7px",
        "description": "Gap between buttons."
      }
    ],
    "keyboard": [
      {
        "keys": "Tab + Enter / Space",
        "description": "Standard button navigation (each page is a droplet-button)."
      }
    ],
    "examples": [
      {
        "code": "<droplet-pagination total=\"12\" page=\"3\"></droplet-pagination>"
      }
    ]
  },
  {
    "tag": "droplet-resizable",
    "group": "Navigation",
    "summary": "A resizable panel grid: drag the soft-body dividers, or resize from the keyboard.",
    "description": "Dividers follow the window-splitter pattern — focusable separators with live aria-valuenow (percent of the first pane). Horizontal drags and arrow keys respect reading direction.",
    "attributes": [
      {
        "name": "direction",
        "type": "\"row\" | \"vertical\" | \"both\"",
        "default": "row",
        "description": "Side-by-side panes, stacked panes, or a 2×2 two-axis split."
      }
    ],
    "properties": [
      {
        "name": "sizes",
        "type": "number[] | { cols, rows }",
        "description": "The current pane fractions (each axis sums to 1); a flat array for a single axis, or { cols, rows } for the 2x2 layout."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?)",
        "description": "Focuses the first divider."
      }
    ],
    "events": [
      {
        "name": "change",
        "detail": "{ sizes }",
        "description": "Fires when a resize commits (drag end or keyboard step); detail.sizes is the new layout."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "The panes (each child becomes one)."
      }
    ],
    "parts": [
      {
        "name": "container",
        "description": "The flex/grid layout container."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-resizable-handle",
        "description": "Divider handle color (platinum token)."
      },
      {
        "name": "--droplet-resizable-handle-active",
        "description": "Hover / drag handle color (accent token)."
      }
    ],
    "keyboard": [
      {
        "keys": "Arrow keys",
        "description": "Moves the focused divider one step (direction-aware on horizontal dividers)."
      }
    ],
    "examples": [
      {
        "title": "Side by side",
        "code": "<droplet-resizable style=\"height: 220px; width: 100%; border: 1px solid var(--droplet-color-border-default, #ECECEF); border-radius: 14px\">\n  <div style=\"padding: 14px\">Left</div>\n  <div style=\"padding: 14px\">Middle</div>\n  <div style=\"padding: 14px\">Right</div>\n</droplet-resizable>"
      },
      {
        "title": "Stacked",
        "code": "<droplet-resizable direction=\"vertical\" style=\"height: 260px; width: 100%; border: 1px solid var(--droplet-color-border-default, #ECECEF); border-radius: 14px\">\n  <div style=\"padding: 14px\">Top</div>\n  <div style=\"padding: 14px\">Bottom</div>\n</droplet-resizable>"
      },
      {
        "title": "Two axes",
        "code": "<droplet-resizable direction=\"both\" style=\"height: 280px; width: 100%; border: 1px solid var(--droplet-color-border-default, #ECECEF); border-radius: 14px\">\n  <div style=\"padding: 14px\">One</div>\n  <div style=\"padding: 14px\">Two</div>\n  <div style=\"padding: 14px\">Three</div>\n  <div style=\"padding: 14px\">Four</div>\n</droplet-resizable>"
      }
    ]
  },
  {
    "tag": "droplet-tab-panel",
    "group": "Navigation",
    "summary": "One panel inside <droplet-tabs>: shown when its tab is active, hidden otherwise.",
    "attributes": [
      {
        "name": "label",
        "type": "string",
        "description": "The tab label (also the panel's accessible name)."
      },
      {
        "name": "value",
        "type": "string",
        "default": "(index)",
        "description": "The value reported by droplet-tabs."
      },
      {
        "name": "active",
        "type": "boolean",
        "description": "Marks the initially visible panel."
      }
    ],
    "properties": [
      {
        "name": "label",
        "type": "string",
        "description": "Read-only label."
      }
    ],
    "methods": [],
    "events": [],
    "slots": [
      {
        "name": "(default)",
        "description": "Panel content."
      }
    ],
    "parts": [],
    "cssProperties": [],
    "keyboard": [],
    "examples": [
      {
        "code": "<droplet-tab-panel label=\"Overview\" active>…</droplet-tab-panel>"
      }
    ]
  },
  {
    "tag": "droplet-tabs",
    "group": "Navigation",
    "summary": "Tabbed views: a sliding soft-body pill tab bar with real tablist semantics and panels that bounce in.",
    "description": "The tab bar is a <droplet-segmented roles=\"tablist\">, so tabs are announced as tabs with aria-selected. Panels are light-DOM <droplet-tab-panel> children; each panel is named after its tab label.",
    "attributes": [
      {
        "name": "value",
        "type": "string",
        "default": "(the panel marked active, else the first)",
        "description": "The active panel's value. Observed live — setting it switches tabs, like assigning the value property."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "description": "Passed to the tab bar."
      }
    ],
    "properties": [
      {
        "name": "value",
        "type": "string",
        "description": "Get or set the active panel value."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?)",
        "description": "Focuses the active tab."
      }
    ],
    "events": [
      {
        "name": "change",
        "detail": "{ value }",
        "description": "Fires when the active tab changes (not on initial mount). It also fires when code sets value."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "<droplet-tab-panel> children."
      }
    ],
    "parts": [
      {
        "name": "tabs",
        "description": "The inner droplet-segmented tab bar."
      }
    ],
    "cssProperties": [],
    "keyboard": [
      {
        "keys": "Arrow keys",
        "description": "Move between tabs (direction-aware, wraps)."
      },
      {
        "keys": "Home / End",
        "description": "First / last tab."
      }
    ],
    "examples": [
      {
        "code": "<droplet-tabs>\n  <droplet-tab-panel label=\"Overview\" active>Project summary.</droplet-tab-panel>\n  <droplet-tab-panel label=\"Activity\">Recent events.</droplet-tab-panel>\n</droplet-tabs>"
      }
    ]
  },
  {
    "tag": "droplet-dialog",
    "group": "Overlays",
    "summary": "A modal dialog that springs in with a jello pop, locks the page and returns focus on close.",
    "description": "While open it portals itself to <body>, freezes background scroll, inerts everything behind it (a true focus trap for keyboard and screen readers) and restores it all on close — even if removed mid-open. Modals stack: one opened from another is the only live one, and closing it restores the one beneath. Named by its label attribute or its first heading.",
    "attributes": [
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (as 0.5)",
        "description": "How far the opening animation overshoots before it settles. At 0.5 and above it is as designed. Below 0.5 it fades, to almost none at 0. The opening itself always plays. Reduced motion skips the animation."
      },
      {
        "name": "open",
        "type": "boolean",
        "description": "The open state (reflected; the closing animation plays before it drops)."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name. When unset, the dialog uses the first h1–h3 or the first element with data-dialog-title, and follows that heading while it is open."
      }
    ],
    "properties": [
      {
        "name": "open",
        "type": "boolean",
        "description": "Get or set the open state."
      }
    ],
    "methods": [
      {
        "signature": "showModal()",
        "description": "Opens the dialog (mirrors the native API)."
      },
      {
        "signature": "focus(options?)",
        "description": "Focuses the dialog surface."
      }
    ],
    "events": [
      {
        "name": "open",
        "detail": "-",
        "description": "Fires when the dialog opens."
      },
      {
        "name": "close",
        "detail": "-",
        "description": "Fires when it closes."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "Dialog content (first heading becomes the accessible name)."
      }
    ],
    "parts": [
      {
        "name": "dialog",
        "description": "The dialog surface."
      },
      {
        "name": "backdrop",
        "description": "The dimming backdrop."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-dialog-radius",
        "default": "24px",
        "description": "Surface corner radius."
      },
      {
        "name": "--droplet-dialog-padding",
        "default": "26px",
        "description": "Surface padding."
      },
      {
        "name": "--droplet-dialog-width",
        "default": "min(460px, 100%)",
        "description": "Surface width."
      }
    ],
    "keyboard": [
      {
        "keys": "Escape",
        "description": "Closes the topmost open modal; with a popover open inside it, Escape closes the popover first."
      },
      {
        "keys": "Tab",
        "description": "Cycles inside the dialog only (everything behind is inert)."
      }
    ],
    "examples": [
      {
        "code": "<droplet-button size=\"small\" onclick=\"this.nextElementSibling.open = true\">Open dialog</droplet-button>\n<droplet-dialog label=\"Example\">\n  <h2>Hello</h2>\n  <p>Escape, the ✕, or the backdrop closes me.</p>\n</droplet-dialog>"
      }
    ]
  },
  {
    "tag": "droplet-drawer",
    "group": "Overlays",
    "summary": "A floating slide-in sheet with a springy overshoot, from the inline-end, inline-start, or bottom.",
    "description": "side accepts logical end (default) / start — which mirror in RTL — plus physical right / left / bottom. Same modal plumbing as the dialog: portal, scroll lock, inert background, focus restore.",
    "attributes": [
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (as 0.5)",
        "description": "How far the opening animation overshoots before it settles. At 0.5 and above it is as designed. Below 0.5 it fades, to almost none at 0. The opening itself always plays. Reduced motion skips the animation."
      },
      {
        "name": "open",
        "type": "boolean",
        "description": "The open state (reflected; the slide-out plays before it drops)."
      },
      {
        "name": "side",
        "type": "\"end\" | \"start\" | \"right\" | \"left\" | \"bottom\"",
        "default": "end",
        "description": "Which edge the sheet slides from. end/start follow reading direction."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name. When unset, the drawer uses the first h1–h3 or the first element with data-drawer-title, and follows that heading while it is open."
      }
    ],
    "properties": [
      {
        "name": "open",
        "type": "boolean",
        "description": "Get or set the open state."
      }
    ],
    "methods": [
      {
        "signature": "focus(options?)",
        "description": "Focuses the sheet."
      }
    ],
    "events": [
      {
        "name": "open",
        "detail": "-",
        "description": "Fires when the drawer opens."
      },
      {
        "name": "close",
        "detail": "-",
        "description": "Fires when it closes."
      }
    ],
    "slots": [
      {
        "name": "(default)",
        "description": "Sheet content."
      }
    ],
    "parts": [
      {
        "name": "sheet",
        "description": "The floating sheet."
      },
      {
        "name": "backdrop",
        "description": "The dimming backdrop."
      },
      {
        "name": "close",
        "description": "The close button."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-drawer-radius",
        "default": "24px",
        "description": "Sheet corner radius."
      },
      {
        "name": "--droplet-drawer-padding",
        "default": "22px",
        "description": "Sheet padding."
      }
    ],
    "keyboard": [
      {
        "keys": "Escape",
        "description": "Closes the topmost open modal; with a popover open inside it, Escape closes the popover first."
      }
    ],
    "examples": [
      {
        "code": "<droplet-button size=\"small\" onclick=\"this.nextElementSibling.open = true\">Open drawer</droplet-button>\n<droplet-drawer label=\"Navigation\">\n  <h3>Drawer</h3>\n  <p>I float in from the inline-end.</p>\n</droplet-drawer>"
      }
    ]
  },
  {
    "tag": "droplet-menu",
    "group": "Overlays",
    "summary": "A dropdown action menu with roving focus and declarative light-DOM items.",
    "description": "Items are <droplet-menu-item> children, re-read on every open so dynamic additions always appear. Focus roves between rows (arrows wrap and skip disabled items); Escape or Tab closes and returns focus to the trigger.",
    "attributes": [
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (as 0.5)",
        "description": "How far the opening animation overshoots before it settles. At 0.5 and above it is as designed. Below 0.5 it fades, to almost none at 0. The opening itself always plays. Reduced motion skips the animation."
      },
      {
        "name": "placement",
        "type": "\"top\" | \"bottom\" | \"left\" | \"right\" | \"start\" | \"end\"",
        "default": "bottom",
        "description": "Preferred side (flips when clipped)."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Menu scale."
      }
    ],
    "properties": [
      {
        "name": "trigger",
        "type": "Element",
        "description": "Read-only: the current slotted trigger."
      }
    ],
    "methods": [
      {
        "signature": "open()",
        "description": "Opens the menu and focuses the first enabled item. Does nothing while the element is not connected."
      },
      {
        "signature": "close()",
        "description": "Closes it and restores focus to the trigger."
      },
      {
        "signature": "toggle()",
        "description": "Flips between the two."
      }
    ],
    "events": [
      {
        "name": "select",
        "detail": "{ value, item }",
        "description": "Fires when an item is picked."
      },
      {
        "name": "open",
        "detail": "-",
        "description": "Fires when the menu opens."
      },
      {
        "name": "close",
        "detail": "-",
        "description": "Fires when it closes."
      }
    ],
    "slots": [
      {
        "name": "trigger",
        "description": "The element that toggles the menu."
      },
      {
        "name": "(default)",
        "description": "<droplet-menu-item> children."
      }
    ],
    "parts": [
      {
        "name": "menu",
        "description": "The floating menu surface (role=\"menu\")."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-menu-min-width",
        "default": "190px",
        "description": "Menu minimum width."
      },
      {
        "name": "--droplet-menu-item-height",
        "default": "40px",
        "description": "Row height."
      },
      {
        "name": "--droplet-menu-radius",
        "default": "15px",
        "description": "Panel corner radius."
      },
      {
        "name": "--droplet-menu-padding",
        "default": "7px",
        "description": "Padding around the row list."
      },
      {
        "name": "--droplet-menu-font-size",
        "default": "14.5px",
        "description": "Row text size."
      },
      {
        "name": "--droplet-menu-item-padding-inline",
        "default": "12px",
        "description": "Row horizontal padding."
      },
      {
        "name": "--droplet-menu-item-radius",
        "default": "9px",
        "description": "Row corner radius."
      }
    ],
    "keyboard": [
      {
        "keys": "Arrow Up / Down",
        "description": "Rove between items (wraps, skips disabled)."
      },
      {
        "keys": "Home / End",
        "description": "First / last enabled item."
      },
      {
        "keys": "Enter / Space",
        "description": "Picks the focused item."
      },
      {
        "keys": "Escape / Tab",
        "description": "Closes and returns focus to the trigger."
      }
    ],
    "examples": [
      {
        "code": "<droplet-menu>\n  <droplet-button slot=\"trigger\" size=\"small\">Actions</droplet-button>\n  <droplet-menu-item value=\"edit\">Edit</droplet-menu-item>\n  <droplet-menu-item value=\"duplicate\">Duplicate</droplet-menu-item>\n  <droplet-menu-item value=\"delete\" danger>Delete</droplet-menu-item>\n</droplet-menu>"
      }
    ]
  },
  {
    "tag": "droplet-menu-item",
    "group": "Overlays",
    "summary": "One entry inside <droplet-menu>: declarative value, disabled and danger states.",
    "attributes": [
      {
        "name": "value",
        "type": "string",
        "default": "(text content)",
        "description": "The value reported in the select event."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Unpickable, skipped by keyboard navigation."
      },
      {
        "name": "danger",
        "type": "boolean",
        "description": "Destructive styling (rose)."
      }
    ],
    "properties": [
      {
        "name": "value",
        "type": "string",
        "description": "Read-only resolved value."
      },
      {
        "name": "disabled",
        "type": "boolean",
        "description": "Read-only disabled state."
      }
    ],
    "methods": [],
    "events": [],
    "slots": [
      {
        "name": "(default)",
        "description": "The item content."
      }
    ],
    "parts": [],
    "cssProperties": [],
    "keyboard": [],
    "examples": [
      {
        "code": "<droplet-menu-item value=\"delete\" danger>Delete</droplet-menu-item>"
      }
    ]
  },
  {
    "tag": "droplet-popover",
    "group": "Overlays",
    "summary": "A click-triggered floating panel: non-modal, anchored to its trigger, dismissed by Escape or clicking outside.",
    "description": "On open, focus moves to the first focusable control in the content, or to the panel. On close, focus returns to the trigger, except when the trigger scrolled out of view. The trigger is resolved live from its slot, so swapping it never leaves a stale reference.",
    "attributes": [
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (as 0.5)",
        "description": "How far the opening animation overshoots before it settles. At 0.5 and above it is as designed. Below 0.5 it fades, to almost none at 0. The opening itself always plays. Reduced motion skips the animation."
      },
      {
        "name": "placement",
        "type": "\"top\" | \"bottom\" | \"left\" | \"right\" | \"start\" | \"end\"",
        "default": "bottom",
        "description": "Preferred side (flips when clipped)."
      },
      {
        "name": "label",
        "type": "string",
        "description": "Accessible name for the panel dialog."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Panel scale."
      }
    ],
    "properties": [
      {
        "name": "trigger",
        "type": "Element",
        "description": "Read-only: the current slotted trigger."
      }
    ],
    "methods": [
      {
        "signature": "open()",
        "description": "Opens the panel. Does nothing while the element is not connected."
      },
      {
        "signature": "close()",
        "description": "Closes it and restores focus."
      },
      {
        "signature": "toggle()",
        "description": "Flips between the two."
      }
    ],
    "events": [
      {
        "name": "open",
        "detail": "-",
        "description": "Fires when the panel opens."
      },
      {
        "name": "close",
        "detail": "-",
        "description": "Fires when it closes."
      }
    ],
    "slots": [
      {
        "name": "trigger",
        "description": "The element that toggles the panel."
      },
      {
        "name": "content",
        "description": "The panel content."
      }
    ],
    "parts": [
      {
        "name": "panel",
        "description": "The floating panel (role=\"dialog\", aria-modal=\"false\")."
      }
    ],
    "cssProperties": [
      {
        "name": "--droplet-popover-min-width",
        "default": "180px",
        "description": "Panel minimum width."
      },
      {
        "name": "--droplet-popover-radius",
        "default": "16px",
        "description": "Panel corner radius."
      }
    ],
    "keyboard": [
      {
        "keys": "Escape",
        "description": "Closes the panel (ignored while a modal covers it)."
      }
    ],
    "examples": [
      {
        "code": "<droplet-popover placement=\"bottom\" label=\"Options\">\n  <droplet-button slot=\"trigger\" size=\"small\">Options</droplet-button>\n  <div slot=\"content\">Anything can live here.</div>\n</droplet-popover>"
      }
    ]
  },
  {
    "tag": "droplet-tooltip",
    "group": "Overlays",
    "summary": "A lightweight tooltip that anchors a themed bubble over its trigger on hover or keyboard focus.",
    "description": "The tooltip text is exposed as the trigger's accessible description via ARIA reflection (idrefs can't cross shadow roots). Escape dismisses without moving the pointer, and the bubble is hoverable (WCAG 1.4.13): it takes pointer events while shown and closes 200 ms after the pointer leaves both trigger and bubble (at once for touch). Opening another tooltip, by hover or focus, closes the open one at once, unless keyboard focus is holding it open. The bubble inverts with the theme and stays AA in both modes.",
    "attributes": [
      {
        "name": "intensity",
        "type": "number (0–1)",
        "default": "unset (as 0.5)",
        "description": "How far the opening animation overshoots before it settles. At 0.5 and above it is as designed. Below 0.5 it fades, to almost none at 0. The opening itself always plays. Reduced motion skips the animation."
      },
      {
        "name": "text",
        "type": "string",
        "description": "The tooltip text (observed live)."
      },
      {
        "name": "placement",
        "type": "\"top\" | \"bottom\" | \"left\" | \"right\" | \"start\" | \"end\"",
        "default": "top",
        "description": "Preferred side; flips when it would clip and start/end follow reading direction."
      },
      {
        "name": "size",
        "type": "\"small\" | \"medium\" | \"large\"",
        "default": "medium",
        "description": "Bubble scale."
      }
    ],
    "properties": [],
    "methods": [
      {
        "signature": "show()",
        "description": "Shows the bubble (positions + tracks the trigger). Does nothing while the element is not connected."
      },
      {
        "signature": "hide()",
        "description": "Hides the bubble and stops tracking."
      }
    ],
    "events": [],
    "slots": [
      {
        "name": "(default)",
        "description": "The trigger element."
      },
      {
        "name": "content",
        "description": "Rich bubble content (replaces the text attribute)."
      }
    ],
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
  }
];
