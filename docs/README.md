# Updating the Website and Documentation

The API page reads data that combines JSDoc and curated component content. It uses `docs/showcase/playgrounds.js` to decide which components get a showcase link.

| File | What It Drives |
| --- | --- |
| `src/components/**`, `src/element/**` | **Source for API member descriptions.** The custom elements manifest analyzer reads JSDoc into `custom-elements.json`. |
| `scripts/attribute-sets.mjs` | **Shared attribute descriptions.** `@attrset <name>` tags in class doc blocks expand to the `@attr` lines in this file. |
| `docs/content/components/<tag>.js` | **Curated content per component.** Each file supplies summaries, long descriptions, keyboard maps, examples, and CSS custom property rows. It can also supply rows and fallbacks for attributes, events, slots, and parts. The `properties` and `methods` lists select the public properties and methods that the API page shows. |
| `docs/content/shared.js` | **Shared site metadata.** Holds `GROUP_ORDER` and `SETTINGS`. |
| `docs/content/content.js` | **Assembled content index.** Re-exports `GROUP_ORDER` and `SETTINGS` from `docs/content/shared.js` and assembles `COMPONENTS` from `docs/content/components/<tag>.js`. Do not hand-edit component prose in this file. |
| `docs/content/data.js` | **Generated data.** `npm run docs:data` merges `custom-elements.json` with the content files into this file. The API page and migration token table read it. Run `npm run docs` after a fresh clone to generate this file. |
| `docs/showcase/playgrounds.js` | **Playground configuration.** It defines preview markup, controls, and event bindings. The API page uses `PLAYGROUNDS` and `NO_PANEL` to choose which showcase links to show. |

The page files have these roles.

- `docs/api/index.js` uses `data.js` to render reference tables. A playground entry outside `NO_PANEL` gets a showcase link such as `../#droplet-button`.
- `docs/showcase/index.js` runs the landing page hero and Tune panel without reading `data.js` or `playgrounds.js`.
- `docs/shared/common.js` manages the shared theme and reduced-motion toggles.
- `docs/shared/site.css` provides shared tokens, top bar styles, code blocks, and placeholders.
- `docs/showcase/showcase.css` and `docs/api/reference.css` hold per-page styles.
- `docs/showcase/index.html` and `docs/api/index.html` provide the HTML skeletons for each page.
- `docs/migration/index.js` uses `TAGS` and `LEGACY_TAGS` from the tag registry for the element-name table. It uses `data.js` for the token table and includes only tags with legacy aliases.

The showcase uses `/`, the API page uses `/api/`, and the migration guide uses `/migration/`. `npm run build:site` copies the pages into `_site/` and preserves their paths. `npm run serve` uses the same URLs for the source files.

## JSDoc Forms and Shared Attribute Sets

Write every JSDoc description in Simplified Technical English (strict mode). Put one idea in each sentence and limit each sentence to 25 words. Use active voice, avoid semicolons, avoid phrasal verbs, and use project terms consistently.

Use these JSDoc forms in `src/components/**` and `src/element/**`:

- `@attr {type} name - text` documents an attribute. Use `@attr {type} [name=value] - text` for a literal default.
- `@fires {Type} name - text` documents an event and its payload type.
- `@slot name - text` documents a named slot. Use `@slot - text` for the default slot.
- `@csspart name - text` documents a CSS shadow part.
- `@cssprop [--name=value] - text` documents a CSS custom property.
- A `/** text */` block above a property or method documents that member.
- `@prop {type} name - text` in a subclass doc block replaces an inherited property's description.
- Inherited methods have no subclass override, so their base description names each component's difference.

Put `@attrset <name>` in a class doc block to expand shared `@attr` lines from `scripts/attribute-sets.mjs`. The available sets are `physics`, `glass-inflow`, `glass-floating`, `glass-toast`, `color`, `color-panel`, `intent`, `link`, and `idle`. Edit a shared description once in `scripts/attribute-sets.mjs` to update every component that uses that set.

### Build Gates

The manifest supplies attribute types, defaults, event payload types, property types, and method signatures. The content rows can supply missing attribute types, defaults, event payload types, and property types. The generator expands string-literal union aliases in property types and method parameter and return types. It marks read-only property types with `(read-only)`.

The drift gate checks that the manifest and content list the same components. It checks descriptions and source matches only for rows that the generator reconciles. A missing description or a description in content triggers a warning for a reconciled member.

- Attribute, event, slot, and part rows use manifest descriptions. A content row without a source match triggers a warning. The generator skips `role`, `aria-*`, and the legacy `jelly` part. It accepts the base `droplet` part from content when the manifest omits it.
- The generator checks property and method descriptions for entries that the content lists. An entry without a public source match triggers a warning. An uncurated public method produces neither a row nor a warning.
- The generator copies CSS custom property rows directly from content, including their descriptions. A manifest `@cssprop` without a content row triggers a warning. A CSS custom property row can exist without `@cssprop`.

`npm run docs` runs `cem analyze` and checks the manifest before it runs `docs:data`. Any documentation drift warning stops `docs:data` before it writes `data.js`.

## Fix a Typo or Edit Documentation

Edit the JSDoc in `src/components/**`, `src/element/**`, or `scripts/attribute-sets.mjs` for API member descriptions. Edit `docs/content/components/<tag>.js` for summaries, long descriptions, keyboard maps, examples, or CSS custom property descriptions. Run `npm run docs` to regenerate `custom-elements.json` and `docs/content/data.js`.

## Add a New Component

1. **Document the API in source JSDoc.** Add `@attr`, `@attrset`, `@fires`, `@slot`, `@csspart`, `@cssprop`, and member doc blocks to the component class.
2. **Create a content file.** Add `docs/content/components/<tag>.js` with `tag`, `group`, `summary`, `description`, and `examples`. Add curated rows as needed. Import the file in `docs/content/content.js`. Add its component to `COMPONENTS`. Run `npm run docs`.
3. **Add playground configuration.** Use the component tag as the key in `PLAYGROUNDS` in `docs/showcase/playgrounds.js`.

   ```js
   'droplet-thing': {
     slot: 'Label text',                        // or `inner` for child markup
     attrs: { label: 'Accessible demo name' },  // optional static attributes
     controls: [variant(), size(), bool('disabled')],
     bind: [{ event: 'change', attr: 'value', get: (el) => el.value }],
     defaults: { disabled: false },             // only where they differ
     note: 'Try the disabled control.',         // optional
   },
   ```

   The control helpers live at the top of `docs/showcase/playgrounds.js`. Add child-only elements such as `droplet-option` to `NO_PANEL` to omit their showcase links.
4. **Reload the API page.** The API page shows the new reference section. A playground entry outside `NO_PANEL` adds a showcase link. The current showcase does not render component playgrounds.

## Change Playground Configuration

- **Different preview markup** → change `slot` (plain text) or `inner` (HTML) in the component's `PLAYGROUNDS` entry.
- **Different options** → change the control's `options` (for example, `pick('tone', ['info', 'success'])`).
- **Read an attribute value after an event** → add a `bind` entry (`{ event, attr, get }`).

## Change the Homepage

The hero heading and lede live in `docs/showcase/index.html` inside `<section class="hero">`. The footer sits at the bottom of the same file. The landing page does not render component panels from `data.js` or `playgrounds.js`.

## Icons

The site and `droplet-alert` use Fluent System Icons. Each glyph is a standalone 24×24 SVG file in `src/icons/*.svg`. `src/icons/index.ts` imports each SVG as a raw string and registers it. Use an icon anywhere with `dropletIcon`:

```js
import { dropletIcon } from 'droplet-ui';

element.innerHTML = dropletIcon('heart', { size: 18 });
```

To add a new icon, copy its 24×24 SVG from [microsoft/fluentui-system-icons](https://github.com/microsoft/fluentui-system-icons) (MIT) into `src/icons/<name>.svg`. Import it in `src/icons/index.ts` and add it to the `ICONS` map. Its name joins the `IconName` type union automatically.

## Publishing

The repository has no Pages workflow yet. It returns once the Droplet site identity is ready. `npm run build:site` runs `npm run build`, regenerates the docs data, and builds a clean `_site/` directory. That directory includes both single-file bundles (`droplet.js` and `droplet-backdrop.js`), the `jelly.js` stub, and `package.js`, without the module tree.
