#!/usr/bin/env node
/**
 * Miracle Cloud theme patcher.
 *
 * Applies the small integration edits that the theme needs to an existing
 * ptero-js panel. Every edit is idempotent: a marker is checked first, so the
 * script can be run again after an update without duplicating code.
 *
 * Usage: node scripts/theme-patch.mjs /path/to/ptero-js
 */
import fs from 'node:fs';
import path from 'node:path';

const target = path.resolve(process.argv[2] || process.cwd());
const problems = [];
const applied = [];
const skipped = [];

function read(rel) {
    return fs.readFileSync(path.join(target, rel), 'utf8');
}

function write(rel, content) {
    fs.writeFileSync(path.join(target, rel), content);
}

function exists(rel) {
    return fs.existsSync(path.join(target, rel));
}

/**
 * @param {string} rel file path
 * @param {{marker: string, from: string, to: string, label: string}[]} edits
 */
function patch(rel, edits) {
    if (!exists(rel)) {
        problems.push(`${rel}: file is missing`);
        return;
    }
    let text = read(rel);
    let changed = false;
    for (const edit of edits) {
        if (text.includes(edit.marker)) {
            skipped.push(`${rel}: ${edit.label}`);
            continue;
        }
        if (!text.includes(edit.from)) {
            problems.push(`${rel}: cannot find the anchor for "${edit.label}". Apply it by hand.`);
            continue;
        }
        text = text.replace(edit.from, edit.to);
        changed = true;
        applied.push(`${rel}: ${edit.label}`);
    }
    if (changed) write(rel, text);
}

if (!exists('package.json') || !exists('server.ts')) {
    console.error(`Not a ptero-js panel: ${target}`);
    process.exit(2);
}

/* ------------------------------------------------------------------ server.ts */
patch('server.ts', [
    {
        label: 'import appearance router',
        marker: "import appearanceRouter from './backend/src/appearance/router';",
        from: "import adminRouter from './backend/src/api/adminRouter';",
        to: "import adminRouter from './backend/src/api/adminRouter';\nimport appearanceRouter from './backend/src/appearance/router';\nimport pluginsRouter from './backend/src/plugins/router';",
    },
    {
        label: 'mount theme and plugin routes',
        marker: 'app.use(appearanceRouter);',
        from: "    app.use('/admin', adminRouter);",
        to: "    app.use(appearanceRouter);\n    app.use(pluginsRouter);\n    app.use('/admin', adminRouter);",
    },
]);

/* --------------------------------------------------------------- spaRouter.ts */
patch('backend/src/api/spaRouter.ts', [
    {
        label: 'import appearance service',
        marker: "import { loadAppearance, themeAssetVersion } from '../appearance/service';",
        from: "import { config } from '../config/index';",
        to: "import { loadAppearance, themeAssetVersion } from '../appearance/service';\nimport { config } from '../config/index';",
    },
    {
        label: 'load appearance for the SPA shell',
        marker: 'const appearance = await loadAppearance();',
        from: '    const siteSettings = await getSiteSettings();',
        to: '    const siteSettings = await getSiteSettings();\n    const appearance = await loadAppearance();',
    },
    {
        label: 'branded page title',
        marker: 'name: appearance.branding.panelName || siteSettings.name,',
        from: '    const siteConfiguration = {\n        name: siteSettings.name,',
        to: '    const siteConfiguration = {\n        name: appearance.branding.panelName || siteSettings.name,',
    },
    {
        label: 'pass appearance to the wrapper',
        marker: 'appearance: {\n            branding: appearance.branding,',
        from: '        bodyClass: isAuthRoute ? \'bg-neutral-900\' : \'bg-neutral-800\',\n        mainBundleSrc: versionedMainBundle,',
        to: "        bodyClass: isAuthRoute ? 'bg-neutral-900' : 'bg-neutral-800',\n        mainBundleSrc: versionedMainBundle,\n        appearance: {\n            branding: appearance.branding,\n            theme: {\n                background: appearance.theme.background,\n                motion: appearance.theme.motion,\n                effects: appearance.theme.effects,\n            },\n            version: themeAssetVersion(),\n        },",
    },
]);

/* ----------------------------------------------------------------- wrapper.ejs */
patch('backend/src/views/wrapper.ejs', [
    {
        label: 'brand favicon and theme links',
        marker: '/themes/miracle/theme.css',
        from: '        <link rel="apple-touch-icon" sizes="180x180" href="/favicons/apple-touch-icon.png">\n        <link rel="icon" type="image/png" href="/favicons/favicon-32x32.png" sizes="32x32">\n        <link rel="icon" type="image/png" href="/favicons/favicon-16x16.png" sizes="16x16">\n        <link rel="manifest" href="/favicons/manifest.json">\n        <link rel="mask-icon" href="/favicons/safari-pinned-tab.svg" color="#bc6e3c">\n        <link rel="shortcut icon" href="/favicons/favicon.ico">\n        <meta name="msapplication-config" content="/favicons/browserconfig.xml">\n        <meta name="theme-color" content="#0e4688">',
        to: '        <link rel="apple-touch-icon" sizes="180x180" href="<%= appearance.branding.faviconUrl %>">\n        <link rel="icon" type="image/svg+xml" href="<%= appearance.branding.faviconUrl %>">\n        <link rel="shortcut icon" href="<%= appearance.branding.faviconUrl %>">\n        <meta name="theme-color" content="<%= appearance.theme.background %>">\n\n        <link rel="stylesheet" href="/themes/miracle/theme.css?v=<%= appearance.version %>">\n        <link rel="stylesheet" href="/themes/miracle/miracle.css?v=<%= appearance.version %>">',
    },
    {
        label: 'theme script and motion flags',
        marker: '/themes/miracle/miracle.js',
        from: '    <body class="<%= bodyClass %>">\n        <% if (!isAuthRoute) { %><div id="modal-portal"></div><% } %>\n        <div id="app"></div>\n        <script src="<%= mainBundleSrc %>" crossorigin="anonymous"></script>\n    </body>',
        to: '    <body class="<%= bodyClass %>" data-mc-motion="<%= appearance.theme.motion %>" data-mc-effects="<%= appearance.theme.effects ? \'1\' : \'0\' %>">\n        <% if (!isAuthRoute) { %><div id="modal-portal"></div><% } %>\n        <div id="app"></div>\n        <script src="<%= mainBundleSrc %>" crossorigin="anonymous"></script>\n        <script src="/themes/miracle/miracle.js?v=<%= appearance.version %>" defer></script>\n    </body>',
    },
]);

/* ----------------------------------------------------- admin header and footer */
patch('backend/src/views/admin/partials/header.ejs', [
    {
        label: 'admin theme stylesheets',
        marker: '/themes/miracle/admin.css',
        from: '        <link rel="stylesheet" href="/themes/pterodactyl/css/checkbox.css">',
        to: '        <link rel="stylesheet" href="/themes/pterodactyl/css/checkbox.css">\n        <link rel="stylesheet" href="/themes/miracle/theme.css?v=<%= typeof themeVersion !== \'undefined\' ? themeVersion : \'1\' %>">\n        <link rel="stylesheet" href="/themes/miracle/admin.css?v=<%= typeof themeVersion !== \'undefined\' ? themeVersion : \'1\' %>">',
    },
    {
        label: 'admin logo',
        marker: '/themes/miracle/mark.svg',
        from: '                <a href="/" class="logo">\n                    <span><%= siteName %></span>\n                </a>',
        to: '                <a href="/admin" class="logo">\n                    <img src="/themes/miracle/mark.svg" alt="<%= siteName %>">\n                    <span><%= siteName %></span>\n                </a>',
    },
    {
        label: 'appearance navigation entry',
        marker: "activeNav === 'appearance'",
        from: '                        <li class="<%= activeNav === \'api\' ? \'active\' : \'\' %>">\n                            <a href="/admin/api"><i class="fa fa-gamepad"></i> <span>Application API</span></a>\n                        </li>',
        to: '                        <li class="<%= activeNav === \'api\' ? \'active\' : \'\' %>">\n                            <a href="/admin/api"><i class="fa fa-gamepad"></i> <span>Application API</span></a>\n                        </li>\n                        <li class="header">MIRACLE CLOUD</li>\n                        <li class="<%= activeNav === \'appearance\' ? \'active\' : \'\' %>">\n                            <a href="/admin/appearance"><i class="fa fa-magic"></i> <span>Appearance</span></a>\n                        </li>',
    },
]);

patch('backend/src/views/admin/partials/footer.ejs', [
    {
        label: 'footer branding',
        marker: '<a href="/"><%= siteName %></a> &bull; Copyright',
        from: '                Copyright &copy; 2015 - <%= new Date().getFullYear() %> <a href="https://pterodactyl.io/">Pterodactyl Software</a> &bull; JTG STUDIO 2026.',
        to: '                <a href="/"><%= siteName %></a> &bull; Copyright &copy; 2015 - <%= new Date().getFullYear() %> <a href="https://pterodactyl.io/">Pterodactyl Software</a> &bull; Panel edition by JTG STUDIO.',
    },
]);

/* --------------------------------------------------------------- adminRouter.ts */
patch('backend/src/api/adminRouter.ts', [
    {
        label: 'import appearance helpers',
        marker: "import { loadAppearance, themeAssetVersion } from '../appearance/service';",
        from: "import { config } from '../config/index';",
        to: "import { config } from '../config/index';\nimport { loadAppearance, themeAssetVersion } from '../appearance/service';",
    },
    {
        label: 'use the saved panel name',
        marker: 'const appearance = await loadAppearance();',
        from: '    const siteSetting = await db.queryOne<{ value: string }>(\n        "SELECT value FROM settings WHERE `key` = \'settings:app:name\'"\n    );',
        to: '    const appearance = await loadAppearance();',
    },
    {
        label: 'render appearance vars',
        marker: 'themeVersion: themeAssetVersion(),',
        from: '        siteName: siteSetting?.value || config.appName,',
        to: '        siteName: appearance.branding.panelName || config.appName,\n        appearanceBranding: appearance.branding,\n        themeVersion: themeAssetVersion(),',
    },
    {
        label: 'store the CurseForge key',
        marker: "settings:plugins:curseforge_key",
        from: "        'settings:java:default_path': String(req.body?.['java:default_path'] || '').trim(),\n    };",
        to: "        'settings:java:default_path': String(req.body?.['java:default_path'] || '').trim(),\n    };\n    // Keep an existing CurseForge key when the field is submitted empty.\n    const curseForgeKey = String(req.body?.['plugins:curseforge_key'] || '').trim();\n    if (curseForgeKey) {\n        updates['settings:plugins:curseforge_key'] = curseForgeKey.slice(0, 200);\n    }",
    },
]);

/* ---------------------------------------------------------------- settings.ejs */
patch('backend/src/views/admin/settings.ejs', [
    {
        label: 'CurseForge key field',
        marker: 'plugins:curseforge_key',
        from: '                        <div class="form-group col-md-4">\n                            <label class="control-label">Default Java Runtime</label>',
        to: '                        <div class="form-group col-md-4">\n                            <label class="control-label">CurseForge API Key</label>\n                            <div>\n                                <input type="password" class="form-control" name="plugins:curseforge_key"\n                                       autocomplete="off" placeholder="Not configured"\n                                       value="<%= settings[\'settings:plugins:curseforge_key\'] || \'\' %>" />\n                                <p class="text-muted"><small>Optional. Stored on the server and never sent to the browser. The CurseForge plugin source stays disabled without it.</small></p>\n                            </div>\n                        </div>\n                        <div class="form-group col-md-4">\n                            <label class="control-label">Default Java Runtime</label>',
    },
]);

console.log(`\nMiracle Cloud patch result for ${target}`);
console.log(`  applied: ${applied.length}`);
for (const line of applied) console.log(`    + ${line}`);
console.log(`  already present: ${skipped.length}`);
for (const line of skipped) console.log(`    = ${line}`);
if (problems.length) {
    console.log(`  needs attention: ${problems.length}`);
    for (const line of problems) console.log(`    ! ${line}`);
    process.exit(1);
}
