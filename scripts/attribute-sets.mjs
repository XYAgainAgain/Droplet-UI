// Shared @attr lines: the manifest config and expand-declarations.mjs replace each "@attrset <name>" in a doc block with its set

const QUALITY = 'The element attribute takes priority over the nearest `data-droplet-quality` scope. Without either, the default is `medium`. The element accepts `lo`, `med`, `md`, and `hi` and converts them to their full names on connection.';

const GLASS = [
  '@attr {string} material - Selects a registered material preset for how the surface takes light. The nearest `data-droplet-material` scope supplies the default when present. Otherwise, the default is `matte`. On a soft body, `matte` paints the fill unchanged without page lights and shades softly toward them when present. `gloss` adds a wet sheen and a rim on the lit edge. It lights the surface from above when the page supplies no lights. Use `setLights()` from the root import or set a `data-droplet-light` direction. An unknown name paints as `matte`. Soft bodies give one console warning per unknown name. The glass presets are `clear`, `tinted`, `frosted`, and `seaglass`. `glass` is another name for `clear`. `clear` bends light at the edge without blur. `frosted` bends as much as `clear` and blurs the backdrop. `tinted` bends more over a wider edge, blurs the backdrop, and tints the glass. `seaglass` bends and blurs less than `tinted` and tints the glass. Each glass preset takes its hue from `color`, `variant`, or the palette accent as applicable. In every browser, glass can bend a canvas you supply to `registerBackdrop()`. Floating panels use the page as their backdrop. Near glass at the same depth merges over that canvas within a `data-droplet-glass-group` container. `data-droplet-glass-bridge` lets near glass at the same depth merge across groups. Over the rest of the page, `tinted`, `frosted`, and `seaglass` blur. In Chromium, enable page refraction with `setGlassRefraction(true)`. In Firefox, mark each element to bend with `data-droplet-glass-source`. Firefox does not bend the page behind floating panels. Safari does not bend the page. `quality` controls when the page blur and bend operate. See the migration guide for browser behavior.',
  '@attr {number} gloss - Material knob (0–1). Sets the sharpness of the sheen on a lit material. A low value gives a broad wet glow. A high value gives a tighter highlight. On glass, it also sets the strength of the glare and the Fresnel glow at the edge. At `1`, the sheen is sharpest and both strengths double. Use `0.5` or omit the knob to keep the material preset\'s value.',
  '@attr {number} clarity - Glass knob (0–1). Sets how clear the glass is through the density of the fill and tint in the body. `0` gives the densest fill. `1` gives the clearest fill. Use `0.5` or omit the knob to keep the preset\'s value. With default `contrast`, the fill keeps at least the density necessary for readable text. `matte` and `gloss` ignore this knob.',
  '@attr {number} refraction - Glass knob (0–1). Sets how far the glass bends what is behind it. `0` barely bends the backdrop. `1` bends it 2× as far. Use `0.5` or omit the knob to keep the preset\'s value. `matte` and `gloss` ignore this knob.',
  '@attr {number} frost - Glass knob (0–1). Sets how much the glass blurs what is behind it. At `0`, the glass is almost clear. `1` blurs 4× as much. Use `0.5` or omit the knob to keep the preset\'s value. `matte` and `gloss` ignore this knob.',
  '@attr {number} tint-strength - Glass knob (0–1). Sets how strongly the fill color tints the glass. The hue comes from `color`, `variant`, or the palette accent as applicable. `0` gives almost no tint. `1` tints 2× as much. Use `0.5` or omit the knob to keep the preset\'s value. `matte` and `gloss` ignore this knob.',
  '@attr {number} bezel - Glass knob (0–1). Sets the width of the curved edge that bends light. `0` gives almost no edge. `1` gives an edge 2× as wide. Use `0.5` or omit the knob to keep the preset\'s value. `matte` and `gloss` ignore this knob.',
  '@attr {"none"|"halo"} contrast - On glass, an omitted or unrecognized value lets the fill thicken as necessary to keep the label readable. A soft glow of the opposite ink around the letters slowly grows or fades as needed. `halo` keeps the fill at the density the look specifies. A ring of the opposite ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. `none` stops the protection for the control. In each mode, the label uses light ink in the dark theme and dark ink in the light theme. An author text color takes priority over theme ink. `matte` and `gloss` ignore this attribute.',
];

export const ATTRIBUTE_SETS = {
  physics: [
    '@attr {string} feel - Selects a registered feel preset for the soft body\'s motion. `gel` moves like jello and rings about twice after a press. `solid` moves like a gummy bear. A firm press dents it slightly and the surface returns without overshoot. The element attribute takes priority over the nearest `data-droplet-feel` scope. Without either, the default is `gel`. An unknown name uses `gel` and gives one console warning per name. Register a new feel with `registerPreset(\'feel\', name, record)`. On feel knobs, `0.5` is neutral and an unset knob keeps the preset\'s value.',
    `@attr {"low"|"medium"|"high"} quality - Caps the cost of physics and glass. At \`low\`, the membrane uses at most 120 samples and 2 normal-blend passes. ${QUALITY} Without a registered backdrop, the glass blurs and bends the page at \`high\` at all times and at \`medium\` only in motion. At \`low\`, the glass skips both effects on the page.`,
    ...GLASS,
    '@attr {number} softness - Feel knob (0–1). Sets how far the surface moves under a press or a passing rim wave. At `0`, the surface is almost rigid and a press moves it about 4% as far as `gel`. `0.5` gives the `gel` setting. `1` moves the surface 2× as far as `gel`. A value has the same meaning on every control. An explicit value replaces the preset\'s value for this knob.',
    '@attr {number} bounce - Feel knob (0–1). Sets how long the surface wobbles before it settles. It also sets how many times a rim wave rebounds. At `0`, the surface returns without wobble or overshoot. `0.5` gives the `gel` setting, which rings about twice after a press. `1` rings several times at a damping ratio of about 0.23. A held press keeps its depth at every value. A value has the same meaning on every control. An explicit value replaces the preset\'s value for this knob.',
    '@attr {number} viscosity - Feel knob (0–1). Sets how thick and slow the motion is, mainly by changing its tempo. A thicker body returns, spins, and drifts more slowly. Its rim wave travels more slowly and stops sooner. A held press keeps its depth and `ripple()` keeps its height. `0` is thin and quick. `0.5` gives the `gel` setting. `1` is thick and slow. A value has the same meaning on every control. An explicit value replaces the preset\'s value for this knob.',
    '@attr {number} spread - Feel knob (0–1). Sets the width of a press and of the rim wave fronts. It also sets how far the fronts travel. At `0`, a press is narrow and its wave stops within one lap. `0.5` gives the `gel` setting. At `1`, the wave travels farthest. A value has the same meaning on every control. An explicit value replaces the preset\'s value for this knob.',
    '@attr {number} depth - Feel knob (0–1). Sets how far a press pushes the surface back. The pressed side recedes and the body tips toward the pointer. A keyboard press sinks the middle. The `gloss` sheen moves toward the side that rises. At `0`, the body barely moves. `0.5` gives the `gel` setting. At `1`, the body moves 2× as far as `gel`. A value has the same meaning on every control. An explicit value replaces the preset\'s value for this knob.',
    '@attr {number} intensity - Feel knob (0–1). Sets the strength of each push on the surface, including rim waves and the resting ripple. At `0`, each push barely moves the surface. A press has about 4% of the strength it has at `gel`. The resting ripple and flares stop at `0`. `0.5` gives the `gel` setting. `1` is about 2× as strong as `gel`. Below `0.5`, a sliding thumb leans less. A switch, slider, or range thumb overshoots less. A checkbox or radio pops less. The control always completes its travel. Popovers, menus, tooltips, dialogs, and drawers use a separate `intensity` attribute for overshoot when they open. A value has the same meaning on every control. An explicit value replaces the preset\'s value for this knob.',
  ],
  'glass-inflow': [
    `@attr {"low"|"medium"|"high"} quality - Caps the cost of glass. ${QUALITY} Without a registered backdrop, the glass panel blurs and bends the page at \`high\` at all times. At \`medium\`, it does so only while the panel changes size. At \`low\`, the panel skips both effects on the page.`,
    ...GLASS,
  ],
  'glass-floating': [
    `@attr {"low"|"medium"|"high"} quality - Caps the cost of glass. ${QUALITY} Without a registered backdrop, an open glass panel uses page blur and refraction at \`high\` and \`medium\` where the browser supports them. At \`low\`, the panel skips both effects on the page.`,
    ...GLASS,
  ],
  'glass-toast': [
    `@attr {"low"|"medium"|"high"} quality - Caps the cost of glass. ${QUALITY} Without a registered backdrop, a visible glass toast uses page blur and refraction at \`high\` and \`medium\` where the browser supports them. At \`low\`, the toast skips both effects on the page.`,
    ...GLASS,
  ],
  'color-panel': [
    '@attr {string} color - Any CSS color for the hue of the glass tint. If you omit it, the panel uses the surface token. `matte` ignores this attribute.',
  ],
  link: [
    '@attr {string} href - The address that the control opens. When you set it, the control is a link. A link does not submit a form. It has no effect on `jelly-*` tags.',
    '@attr {string} target - The browsing context that opens the address, for example `_blank`. It has an effect only if you set `href`.',
    '@attr {string} rel - The relationship between this page and the address. It has an effect only if you set `href`.',
    '@attr {string} download - Tells the browser to download the address. The value is the suggested file name. It has an effect only if you set `href`.',
  ],
  color: [
    '@attr {string} color - Accepts any CSS color the browser understands for the fill or accent. Examples include `#beef69`, `oklch()`, and named colors. It overrides `intent` and `variant`. Text or a mark uses the color with stronger contrast, white or near-black. The control ignores an invalid color and gives one console warning.',
  ],
  intent: [
    '@attr {"accent"|"neutral"|"info"|"success"|"warning"|"danger"|"highlight"} intent - Sets a semantic color role from the theme hues. `danger` uses rose, `success` uses mint, `warning` uses amber, and `info` uses azure. `highlight` uses clear highlighter yellow. It overrides `variant`. It never implies an ARIA role.',
  ],
  idle: [
    '@attr {"none"} idle - Controls resting motion. `none` stops the resting ripple of the `liquid`, `plasma`, and `gas` feels on this control. If you omit the attribute, the feel decides. The `plasma` ripple sometimes produces a flare. The flare bulges and launches a small rim wave. The `gas` billow drifts and turns without spinning. Reduced motion, `quality="low"`, and `intensity="0"` also stop the ripple. It stops when the control is outside the viewport or the tab is hidden. At most 12 controls on a page ripple at once.',
  ],
};

const DOC_BLOCK = /\/\*\*[\s\S]*?\*\//g;
const TAG_LINE  = /^([ \t]*\*?[ \t]*)@attrset(?![\w-])(.*?)(\r?)$/gm;

const ATTR_NAME = /^@attr \{[^}]*\} \[?([^\s=\]]+)/;

/* Throws unless every @attrset line in a doc block names exactly one known set */
export function expandAttributeSets (source, file) {
  return source.replace(DOC_BLOCK, (block) => {
    const expanded = block.replace(TAG_LINE, (_, lead, rest, cr) => {
      const name = rest.trim();

      if (!Object.hasOwn(ATTRIBUTE_SETS, name)) {
        throw new Error(`${file}: "@attrset${rest}" must name exactly one of: ${Object.keys(ATTRIBUTE_SETS).join(', ')}`);
      }

      return ATTRIBUTE_SETS[name].map((line) => lead + line + cr).join('\n');
    });

    if (/@attrset/.test(expanded)) {
      throw new Error(`${file}: an @attrset tag must open its own line in a doc block`);
    }

    return expanded;
  });
}

// A built module holds strings and CSS, so only a line that opens with the block's `*` counts as a tag
const MODULE_TAG_LINE = /^([ \t]*\*[ \t]*)@attrset[ \t]+([\w-]+)[ \t]*(\r?)$/gm;

/* One line per tag, so a source map beside the file keeps its line numbers */
export function nameAttributeSets (source, file) {
  const named = source.replace(MODULE_TAG_LINE, (_, lead, name, cr) => {
    if (!Object.hasOwn(ATTRIBUTE_SETS, name)) {
      throw new Error(`${file}: "@attrset ${name}" must name one of: ${Object.keys(ATTRIBUTE_SETS).join(', ')}`);
    }

    const names = ATTRIBUTE_SETS[name].map((line) => {
      const match = line.match(ATTR_NAME);

      if (!match) {
        throw new Error(`attribute set "${name}": "${line}" must read "@attr {type} name - description"`);
      }

      return `\`${match[1]}\``;
    });

    return `${lead}Shared attributes: ${names.join(', ')}. The .d.ts file beside this module documents them.${cr}`;
  });

  if (named.includes('@attrset')) {
    throw new Error(`${file}: an @attrset tag is left in the module`);
  }

  return named;
}
