// Shared @attr lines: the manifest config and expand-declarations.mjs replace each "@attrset <name>" in a doc block with its set

export const ATTRIBUTE_SETS = {
  physics: [
    '@attr {string} feel - The registered feel preset that drives the physics. Inherits from a `data-droplet-feel` scope. On the feel knobs, 0.5 is neutral and an unset knob keeps the preset\'s value.',
    '@attr {"low"|"medium"|"high"} quality - Caps the cost of the physics. Also accepts `med`, `lo`, and `hi`. Inherits from a `data-droplet-quality` scope.',
    '@attr {string} material - The registered material preset: "matte" (default), "gloss", "clear", "smoked", or "lagoon". "glass" is "clear" in both modes. Inherits from a `data-droplet-material` scope. Over a registered backdrop, glass in the same `data-droplet-glass-group` container merges with near glass at the same depth. Glass with no registered backdrop does not bend the page behind it, and "smoked" and "lagoon" blur it. In Firefox, add `data-droplet-glass-source` to each element that the glass must bend. In Chromium, call `setGlassRefraction(true)` from `droplet-ui/backdrop`. Safari does not bend the page.',
    '@attr {number} gloss - Material knob, 0–1: the sharpness of the sheen, and on glass the strength of the rim, the specular, and the edge glow. 0.5 or unset keeps the material preset\'s value.',
    '@attr {number} clarity - Glass knob, 0–1: how clear the glass is. 0 is the densest fill, and 1 is the clearest. 0.5 or unset keeps the preset\'s value.',
    '@attr {number} refraction - Glass knob, 0–1: how far the glass bends the page behind it. 0.5 or unset keeps the preset\'s value.',
    '@attr {number} frost - Glass knob, 0–1: how much the glass blurs the page behind it. 0.5 or unset keeps the preset\'s value.',
    '@attr {number} tint-strength - Glass knob, 0–1: how strongly the fill color tints the glass. 0.5 or unset keeps the preset\'s value.',
    '@attr {number} bezel - Glass knob, 0–1: the width of the curved edge that bends the light. 0.5 or unset keeps the preset\'s value.',
    '@attr {"none"|"halo"} contrast - On glass, the fill thickens when it must to keep the label readable. "halo" keeps the glass as the look sets it. A ring of the other ink around each letter and icon keeps the label readable. A placeholder mixes the ink with the ring color. "none" stops the protection. The ink changes between light and dark for each value. Any other value, or no value, keeps the fill protection.',
    '@attr {number} softness - Feel knob, 0–1: how far the surface moves under a press. 0 is almost rigid, and 1 moves twice as far.',
    '@attr {number} bounce - Feel knob, 0–1: how long the surface wobbles before it settles. 0 does not wobble, 0.5 rings about twice, and 1 rings several times.',
    '@attr {number} viscosity - Feel knob, 0–1: how thick and slow the motion is. 0 is thin and quick, and 1 is thick and slow. A held press keeps its depth.',
    '@attr {number} spread - Feel knob, 0–1: how wide a press reaches and how far a rim wave travels. At 0 the press is narrow and its wave stops within one lap. 1 travels the farthest.',
    '@attr {number} depth - Feel knob, 0–1: how far a press pushes the surface back and tips it toward the pointer. 0 barely moves it, and 1 moves it twice as far.',
    '@attr {number} intensity - Feel knob, 0–1: the strength of every push the surface takes. 0 is barely perceptible, and 1 is about twice as strong.',
  ],
  color: [
    '@attr {string} color - Any CSS color for the fill or accent. Overrides `intent` and `variant`. Text or a mark on it turns white or near-black, whichever reads better.',
  ],
  intent: [
    '@attr {"accent"|"neutral"|"info"|"success"|"warning"|"danger"|"highlight"} intent - Semantic color role, not an ARIA role. Overrides `variant`.',
  ],
  idle: [
    '@attr {"none"} idle - "none" stops the resting ripple of the liquid, plasma, and gas feels. When unset, the feel decides.',
  ],
};

const DOC_BLOCK = /\/\*\*[\s\S]*?\*\//g;
const TAG_LINE  = /^([ \t]*\*?[ \t]*)@attrset(?![\w-])(.*?)(\r?)$/gm;

const ATTR_NAME = /^@attr \{[^}]*\} (\S+)/;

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
