/**
 * ---------------------------------------------------------------------------
 * All in One Accessibility® - ApostropheCMS module
 * ---------------------------------------------------------------------------
 * 1. Widget: every page of the website gets the All in One Accessibility widget
 *    script (views/scriptTag.html, appended to <head>). The widget loads the
 *    settings saved for the website by itself. When the website was registered
 *    by an admin in the EU, the EU widget script is used.
 *
 * 2. Settings page: "All in One Accessibility" in the admin bar opens the
 *    settings page in a modal (ui/apos/components/AllInOneAccessibilitySettings.vue).
 *    The page is its own HTML document (views/layout.ejs), so the website's CSS
 *    and the widget never load on it. Signed-in admins only.
 *
 *      GET  <settingsPath>/                  The settings page (light theme). Reads ?url=, ?username=, ?email=
 *      POST <settingsPath>/route?action=...  AJAX route used by the page. Every response is JSON.
 *      GET  <settingsPath>/assets/...        CSS, JavaScript and icons
 *
 *    <settingsPath> defaults to /api/v1/apostrophecms-plugin-all-in-one-accessibility/settings
 *
 * A website that is not registered yet is registered for the free widget (once)
 * as soon as the settings page opens, with no_required_eu from ipapi.co (EU or not)
 * and the signed-in admin's name and email.
 *
 * Route actions (app/skynet-widget.js):
 *   fetchWidgetSettings  Load settings ({"not_registered": true} for a new website; never registers)
 *   registerDomain       Register the free widget for a new website (once), with no_required_eu
 *   getDashboardLink     Dashboard sign-in link, manage_domain from check-website (paid plans)
 *   fetchScanDetails     Accessibility Score tab: scan results of a domain (paid plans)
 *
 * Module options (app.js), all optional:
 *   domain        Website domain. Default: the host of the Apostrophe `baseUrl`,
 *                 otherwise the host the request was made to
 *   widget        Add the widget to the website. Default: true
 *   region        Widget script: 'auto' (default) | 'global' | 'eu'
 *   settingsPath  Path of the settings page. Default: <module action URL>/settings
 */

import fs from 'node:fs';
import path from 'node:path';
import ejs from 'ejs';
import * as config from './app/config.js';
import { aioaRequest, aioaSlug, asset, jsonForScript, lastValue } from './app/helpers.js';
import * as SkynetWidget from './app/skynet-widget.js';

const VIEWS_DIR = path.join(config.AIOA_ROOT, 'views');
const ASSETS_DIR = path.join(config.AIOA_ROOT, 'assets');
const LOG_PREFIX = 'All in One Accessibility:';

// Route actions, by name (the same names as the other language versions)
const ACTIONS = {
  fetchWidgetSettings: SkynetWidget.fetchWidgetSettings,
  registerDomain: SkynetWidget.registerDomain,
  getDashboardLink: SkynetWidget.getDashboardLink,
  fetchScanDetails: SkynetWidget.getScanDetails,
};

// Seconds a page waits for the widget region (global or EU) before it uses the global script
const REGION_TIMEOUT = 3;

// How long a widget region is remembered: a known region for 6 hours, an unknown one
// (website not registered yet, API not reachable) for 1 minute
const REGION_TTL = 6 * 60 * 60 * 1000;
const REGION_RETRY_TTL = 60 * 1000;

// Content types of the files in assets/
const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

export default {
  options: {
    label: 'All in One Accessibility',
    domain: '',
    widget: true,
    region: 'auto',
    settingsPath: '',
  },

  init(self) {
    self.settingsPath = normalizePath(self.options.settingsPath) || `${self.action}/settings`;

    // Widget region by domain: { base, expires } or a pending lookup
    self.regionCache = new Map();

    self.apos.template.append('head', `${self.__meta.name}:scriptTag`);
    self.addManagerModal();
    self.addToAdminBar();
    self.enableBrowserData();
  },

  methods(self) {
    return {
      addManagerModal() {
        self.apos.modal.add(
          self.__meta.name,
          self.getComponentName('managerModal', 'AllInOneAccessibilitySettings'),
          { moduleName: self.__meta.name }
        );
      },

      addToAdminBar() {
        // Admins only, like the settings page and its route (see canManage)
        self.apos.adminBar.add(
          self.__meta.name,
          self.options.label,
          { action: 'edit', type: '@apostrophecms/user' }
        );
      },

      getBrowserData(req) {
        if (!self.canManage(req)) {
          return false;
        }
        return {
          settingsUrl: self.apos.prefix + self.settingsPath + '/',
        };
      },

      /**
       * Platform integration point: who may open the settings page and call its route.
       * Default: admins (users who may edit other users). Extend this method to change it.
       */
      canManage(req) {
        return !!req.user && self.apos.permission.can(req, 'edit', '@apostrophecms/user');
      },

      /**
       * Website domain: the module option "domain", otherwise the host of the Apostrophe
       * baseUrl, otherwise the host of the request ('' when none is a valid domain).
       */
      websiteDomain(req) {
        for (const value of [ self.options.domain, self.apos.baseUrl, req.hostname ]) {
          const domain = SkynetWidget.normalizeDomain(value);
          if (SkynetWidget.isValidDomain(domain)) {
            return domain;
          }
        }
        return '';
      },

      /**
       * Widget script for the website (without the query string):
       *   region 'eu' / 'global'  that script
       *   region 'auto'           the EU script when the website was registered from the EU
       *                           (no_required_eu = 0), otherwise the global script
       */
      async widgetScriptBase(domain) {
        if (self.options.region === 'eu') {
          return config.AIOA_WIDGET_SCRIPT_EU;
        }
        if (self.options.region === 'global' || !domain) {
          return config.AIOA_WIDGET_SCRIPT;
        }

        const cached = self.regionCache.get(domain);
        if (cached && cached.pending) {
          return cached.pending;
        }
        if (cached && cached.expires > Date.now()) {
          return cached.base;
        }

        // One lookup at a time per domain: other page views wait for the same answer
        const pending = SkynetWidget.getWidgetRegion(domain, REGION_TIMEOUT).then((region) => {
          const base = region === 'eu' ? config.AIOA_WIDGET_SCRIPT_EU : config.AIOA_WIDGET_SCRIPT;
          self.regionCache.set(domain, {
            base,
            expires: Date.now() + (region ? REGION_TTL : REGION_RETRY_TTL),
          });
          return base;
        });
        self.regionCache.set(domain, { pending });
        return pending;
      },

      /** Render the settings page (views/layout.ejs) */
      renderSettingsPage(req) {
        const query = aioaRequest(req.query);

        // Everything the templates need (views/layout.ejs)
        const page = {
          domain: query.url || self.websiteDomain(req),
          name: query.username || (req.user && (req.user.title || req.user.username)) || '',
          email: query.email || (req.user && req.user.email) || '',
        };

        return ejs.renderFile(path.join(VIEWS_DIR, 'layout.ejs'), {
          page,
          cfg: config,
          asset,
          slug: aioaSlug,
          jsonForScript,
        }, {
          cache: process.env.NODE_ENV === 'production',
        });
      },
    };
  },

  routes(self) {
    const base = self.settingsPath;

    return {
      get: {
        // Express matches this route with and without the trailing slash
        async [base + '/'](req, res) {
          // The page loads its assets and route relative to the folder: always open it with a trailing slash.
          // req.url has no sitewide prefix; Apostrophe's res.redirect adds it back.
          const url = new URL(req.url, 'http://localhost');
          if (!url.pathname.endsWith('/')) {
            return res.redirect(302, url.pathname + '/' + url.search);
          }
          if (!self.canManage(req)) {
            return sendForbidden(res, 'Only signed-in admins can open the All in One Accessibility settings.');
          }
          try {
            const html = await self.renderSettingsPage(req);
            res.set({
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Robots-Tag': 'noindex, nofollow',
            });
            res.send(html);
          } catch (err) {
            self.apos.util.error(LOG_PREFIX, err);
            res.status(500).send('Unable to load the All in One Accessibility settings.');
          }
        },

        // CSS, JavaScript and icons. Only .css, .js and .svg files inside assets/ are served.
        [base + '/assets/*'](req, res) {
          const file = path.join(ASSETS_DIR, path.normalize('/' + (req.params[0] || '')));
          const type = MIME_TYPES[path.extname(file)];
          if (!type || !file.startsWith(ASSETS_DIR + path.sep)) {
            return res.status(404).send('Not found');
          }
          fs.stat(file, (err, stat) => {
            if (err || !stat.isFile()) {
              return res.status(404).send('Not found');
            }
            res.set({
              'Content-Type': type,
              'Cache-Control': 'public, max-age=86400',
            });
            fs.createReadStream(file).pipe(res);
          });
        },
      },

      post: {
        // AJAX router used by the page. Apostrophe's CSRF check applies to this route.
        async [base + '/route'](req, res) {
          if (!self.canManage(req)) {
            return sendJson(res, { error: 'Only signed-in admins can change the All in One Accessibility settings.' }, 403);
          }

          const action = lastValue(req.query.action);
          if (!Object.hasOwn(ACTIONS, action)) {
            return sendJson(res, { error: 'Unknown action.' });
          }

          const fields = {};
          for (const [ key, value ] of Object.entries(req.body || {})) {
            fields[key] = lastValue(value);
          }

          try {
            const result = await ACTIONS[action](fields);
            // A new registration changes the widget region: look it up again on the next page view
            if (action === 'registerDomain') {
              self.regionCache.delete(SkynetWidget.normalizeDomain(fields.url));
            }
            sendJson(res, result);
          } catch (err) {
            self.apos.util.error(LOG_PREFIX, err);
            sendJson(res, { error: 'Unable to process the request. Please try again.' }, 500);
          }
        },
      },
    };
  },

  components(self) {
    return {
      // The widget <script> tag (views/scriptTag.html), on every page of the website
      async scriptTag(req) {
        if (self.options.widget === false) {
          return { scriptUrl: '' };
        }
        const base = await self.widgetScriptBase(self.websiteDomain(req));
        return {
          scriptUrl: base + config.AIOA_WIDGET_QUERY,
          scriptId: config.AIOA_WIDGET_SCRIPT_ID,
        };
      },
    };
  },
};

/* =======================================================================
 * Helpers
 * ===================================================================== */

/** "settings/" -> "/settings", "" -> "" */
function normalizePath(value) {
  const trimmed = String(value || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }
  return trimmed.startsWith('/') ? trimmed : '/' + trimmed;
}

function sendJson(res, data, status = 200) {
  res.status(status).set('Content-Type', 'application/json; charset=utf-8').send(JSON.stringify(data));
}

function sendForbidden(res, message) {
  res.status(403).set({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  }).send(message);
}
