/**
 * ---------------------------------------------------------------------------
 * All in One Accessibility - view helpers
 * ---------------------------------------------------------------------------
 * Small functions used by index.js and the templates in views/.
 */

import fs from 'node:fs';
import path from 'node:path';
import { AIOA_ROOT } from './config.js';

/** Last value of a query / form field ("a=1&a=2" gives "2"), '' when missing or not text */
export function lastValue(value) {
  if (Array.isArray(value)) {
    value = value[value.length - 1];
  }
  return typeof value === 'string' ? value : '';
}

/**
 * Clean the query string sent by the platform.
 *
 * Platforms that cannot provide the admin details (for example headless
 * setups) may send raw placeholders such as "{email}". Those are treated as
 * missing values, so the website is registered with no-reply@<website>.
 */
export function aioaRequest(query) {
  const cleaned = {};
  for (const [key, raw] of Object.entries(query || {})) {
    const value = lastValue(raw);
    cleaned[key] = /^\{.*\}$/.test(value.trim()) ? '' : value.replace(/[{}]/g, '').trim();
  }
  return cleaned;
}

/**
 * URL of a file in /assets with a version stamp (file modified time), so
 * browsers always load the latest CSS / JS after an update.
 */
export function asset(file) {
  let stamp = 1;
  try {
    stamp = Math.floor(fs.statSync(path.join(AIOA_ROOT, 'assets', file)).mtimeMs / 1000);
  } catch (err) {
    // missing file: keep 1
  }
  return 'assets/' + file + '?v=' + stamp;
}

/** Element id slug: "top_left" => "top-left", "aioa-extra-small-icon" => "extra-small". */
export function aioaSlug(value) {
  return value.replaceAll('aioa-', '').replaceAll('-icon', '').replaceAll('_', '-');
}

/** JSON for a <script type="application/json"> block: <, >, & and ' are escaped */
export function jsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003C')
    .replace(/>/g, '\\u003E')
    .replace(/&/g, '\\u0026')
    .replace(/'/g, '\\u0027');
}
