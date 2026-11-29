// /migration renderer: tables come from the shipped registry and docs data, so they can't drift

import '../../package.js';

import { escapeHTML, wireMotionToggle, wireThemeToggle } from '../shared/common.js';

import * as registry        from '../../dist/droplet.js';
import { COMPONENTS }       from '../content/data.js';

wireMotionToggle(document.getElementById('motionToggle'));
wireThemeToggle(document.getElementById('themeToggle'));

document.querySelector('[data-subnav-showcase]')?.addEventListener('click', () => {
  window.location.href = '../';
});
document.querySelector('[data-subnav-api]')?.addEventListener('click', () => {
  window.location.href = '../api/';
});
document.querySelector('[data-subnav-migration]')?.addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

const PREFIX = /^(jelly|droplet)-/;

const pascal = (key) => key.charAt(0).toUpperCase() + key.slice(1);

const { TAGS = {}, LEGACY_TAGS = {} } = registry;

// Only Jelly UI's elements have a legacy twin; a newer one has nothing to migrate from
const elementRows = Object.keys(LEGACY_TAGS).sort((a, b) => TAGS[a].localeCompare(TAGS[b])).map((key) => `
  <tr>
    <td><code>&lt;${escapeHTML(LEGACY_TAGS[key])}&gt;</code></td>
    <td><code>&lt;${escapeHTML(TAGS[key])}&gt;</code></td>
    <td><code>Jelly${escapeHTML(pascal(key))}</code></td>
    <td><code>Droplet${escapeHTML(pascal(key))}</code></td>
  </tr>`).join('');

document.querySelector('#elementTable tbody').innerHTML = elementRows
  || '<tr><td colspan="4">The registry exported no tags; rebuild <code>dist/</code>.</td></tr>';

const stemOf = (name) => name.replace(/^--(jelly|droplet)-/, '');

function tokenGroup (item) {
  const stems = [...new Map((item.cssProperties || []).map((p) => [stemOf(p.name), p])).entries()];

  if (stems.length === 0) {
    return '';
  }

  const tag  = item.tag.replace(PREFIX, 'droplet-');
  const rows = stems.map(([stem, p]) => `
    <tr>
      <td><code>--jelly-${escapeHTML(stem)}</code></td>
      <td><code>--droplet-${escapeHTML(stem)}</code></td>
      <td>${p.default != null ? `<code>${escapeHTML(String(p.default))}</code>` : '<span class="dash">–</span>'}</td>
    </tr>`).join('');

  return `
    <section class="token-group" aria-labelledby="tokens-${escapeHTML(tag)}">
      <h3 id="tokens-${escapeHTML(tag)}">&lt;${escapeHTML(tag)}&gt;</h3>
      <div class="table-scroll">
        <table>
          <caption>Custom properties read by ${escapeHTML(tag)}, under both names</caption>
          <thead>
            <tr>
              <th scope="col">Jelly name</th>
              <th scope="col">Droplet name</th>
              <th scope="col">Default</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`;
}

const migrated = new Set(Object.keys(LEGACY_TAGS).map((key) => TAGS[key]));

document.getElementById('tokenGroups').innerHTML = COMPONENTS.filter((item) => migrated.has(item.tag)).map(tokenGroup).join('')
  || '<p class="note">No token data yet; run <code>npm run docs</code>.</p>';

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-copy]');

  if (!button) {
    return;
  }

  const code = button.closest('.code')?.querySelector('code')?.textContent || '';

  // aria-label changes too, or a screen reader only hears the old name
  const label = button.getAttribute('aria-label');

  navigator.clipboard?.writeText(code).then(() => {
    button.textContent = 'Copied';
    button.setAttribute('aria-label', 'Copied');
    setTimeout(() => {
      button.textContent = 'Copy';
      if (label) button.setAttribute('aria-label', label);
    }, 1200);
  });
});
