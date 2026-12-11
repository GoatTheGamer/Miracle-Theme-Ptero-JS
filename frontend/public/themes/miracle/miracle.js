/* Miracle Cloud — client theme behaviour.
 * Runs after the Pterodactyl SPA bundle. It only adds branding elements and
 * reads public branding data; it never changes API payloads or permissions.
 */
(function () {
    'use strict';

    var branding = null;
    var appliedFor = new WeakSet();

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function safeText(value, fallback) {
        return typeof value === 'string' && value.trim() ? value.trim() : fallback;
    }

    function brandLogo() {
        // Compact mark beside the wordmark in the navigation bar.
        var img = el('img', 'mc-logo');
        img.src = branding.logoMarkUrl || branding.logoUrl;
        img.alt = branding.panelName;
        return img;
    }

    function styleLogo() {
        var logo = document.getElementById('logo');
        if (!logo || appliedFor.has(logo)) return;
        var anchor = logo.querySelector('a');
        if (!anchor) return;
        appliedFor.add(logo);
        anchor.textContent = '';
        anchor.appendChild(brandLogo());
        anchor.appendChild(el('span', 'mc-brand-text', branding.panelName));
    }

    function styleLogin() {
        var form = document.querySelector('#app form');
        var card = document.querySelector('[class*="LoginFormContainer"]') || form;
        if (!form || appliedFor.has(form)) return;
        appliedFor.add(form);

        // The heading lives outside the form in the Pterodactyl markup.
        var heading = (card && card.querySelector('h2')) || form.querySelector('h2');
        if (heading) {
            heading.textContent = safeText(branding.login.heading, 'Welcome to ' + branding.panelName);
        }
        // Keep exactly one subtitle, placed under the heading.
        document.querySelectorAll('.mc-login-sub').forEach(function (node, index) {
            if (index > 0) node.remove();
        });
        if (branding.login.subtitle && !document.querySelector('.mc-login-sub') && heading) {
            heading.parentNode.insertBefore(el('p', 'mc-login-sub', branding.login.subtitle), heading.nextSibling);
        }

        var inner = form.firstElementChild || form;

        // Reuse Pterodactyl's own logo slot instead of adding a new column,
        // so the two-column desktop layout keeps working.
        var logo = form.querySelector('img');
        if (logo && branding.logoUrl) {
            logo.src = branding.logoUrl;
            logo.alt = branding.panelName;
            logo.classList.add('mc-login-logo');
        }

        if (branding.login.announcement) {
            inner.insertBefore(el('div', 'mc-login-announce', branding.login.announcement), inner.firstChild);
        }


        var footNote = form.querySelector('p');
        if (footNote) {
            var link = footNote.querySelector('a');
            if (link && !link.dataset.mc) {
                link.dataset.mc = '1';
                link.href = branding.communityUrl || branding.supportUrl || link.href;
                if (branding.footerText) {
                    footNote.textContent = '';
                    footNote.appendChild(link);
                    footNote.insertBefore(document.createTextNode(branding.footerText + ' '), link);
                }
            }
        }
    }

    // Adds a Plugins entry to the SPA server navigation. The page itself is
    // rendered by the panel (server-side) because the client bundle is prebuilt.
    function styleServerNav() {
        var match = window.location.pathname.match(/^\/server\/([A-Za-z0-9-]+)/);
        if (!match) return;
        var bar = document.getElementById('logo') ? document.getElementById('logo').parentElement : null;
        if (!bar || bar.querySelector('.mc-plugin-link')) return;
        var link = el('a', 'mc-plugin-link', 'Plugins');
        link.href = '/server/' + match[1] + '/plugins';
        link.title = 'Minecraft plugin manager';
        bar.appendChild(link);
    }

    /* --------------------------------------------------- server sidebar shell */
    var NAV_ICONS = {
        console: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h6"/>',
        files: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
        databases: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
        schedules: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        users: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 2.7-5 6-5s6 2 6 5"/><path d="M16 11a3 3 0 1 0 0-6"/>',
        network: '<path d="M12 3v6M5 21v-4a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v4"/><circle cx="12" cy="11" r="2"/>',
        startup: '<path d="M4 7h16M4 12h10M4 17h7"/>',
        backups: '<path d="M4 7v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7"/><path d="M4 7h16M9 7V5h6v2"/>',
        settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.3 1a7 7 0 0 0-1.7-1l-.3-2.5H10l-.4 2.5a7 7 0 0 0-1.6 1l-2.3-1-2 3.4L5.8 11a7 7 0 0 0 0 2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 1.6 1l.4 2.5h3.6l.3-2.5a7 7 0 0 0 1.7-1l2.3 1 2-3.4-2-1.5c.1-.3.1-.6.1-1z"/>',
        activity: '<path d="M3 12h4l2-6 3 12 2-6h7"/>',
        plugins: '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M12 9v6M9 12h6"/>',
        dashboard: '<path d="M4 10l8-6 8 6v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/>',
        account: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.3 3-5.5 7-5.5s7 2.2 7 5.5"/>',
        default: '<circle cx="12" cy="12" r="7"/>',
    };

    function navIcon(name) {
        var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.8');
        svg.innerHTML = NAV_ICONS[name] || NAV_ICONS.default;
        return svg;
    }

    function navItem(href, label, key, active) {
        var link = el('a', 'mc-nav-item' + (active ? ' active' : ''));
        link.href = href;
        link.appendChild(navIcon(key));
        link.appendChild(document.createTextNode(label));
        return link;
    }

    var serverMeta = null;

    function loadServerMeta(uuid) {
        Promise.all([
            fetch('/api/client/servers/' + uuid, { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
            fetch('/api/client/account', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
        ]).then(function (out) {
            serverMeta = {
                name: (out[0] && out[0].attributes && out[0].attributes.name) || '',
                user: (out[1] && out[1].attributes && out[1].attributes.username) || '',
            };
            paintServerName(uuid);
        }).catch(function () { /* name stays as the short uuid */ });
    }

    function paintServerName(uuid) {
        var node = document.querySelector('.mc-spa-side .mc-side-server strong');
        if (node && serverMeta && serverMeta.name) node.textContent = serverMeta.name;
        var foot = document.querySelector('.mc-spa-side .mc-side-foot');
        if (foot && serverMeta && serverMeta.user) foot.textContent = serverMeta.user;
    }

    // Mirrors the SPA tabs in a vertical sidebar, the same shape as the
    // server-side pages (plugins). The links are the bundle's own hrefs.
    function styleServerShell() {
        var match = window.location.pathname.match(/^\/server\/([A-Za-z0-9-]+)/);
        if (!match) return;
        var uuid = match[1];
        var app = document.querySelector('#app > div:not([class*="ProgressBar"])');
        if (!app) return;
        var tabs = app.querySelector('[class*="SubNavigation"]');
        if (!tabs) return;

        document.body.classList.add('mc-spa-server');

        var here = window.location.pathname.replace(/\/$/, '');
        var side = app.querySelector('.mc-spa-side');
        if (!side) {
            side = el('aside', 'mc-spa-side');
            app.insertBefore(side, app.firstChild);
        } else if (side.getAttribute('data-mc-path') === here + '|' + location.search) {
            // Already built for this route: only keep the active item current.
            Array.prototype.forEach.call(side.querySelectorAll('a.mc-nav-item'), function (link) {
                var href = (link.getAttribute('href') || '').replace(/\/$/, '');
                link.classList.toggle('active', href === here);
            });
            return;
        }
        side.setAttribute('data-mc-path', here + '|' + location.search);
        side.textContent = '';

        var brand = el('a', 'mc-side-brand');
        brand.href = '/';
        var mark = el('img');
        mark.src = branding.logoMarkUrl || branding.logoUrl;
        mark.alt = '';
        brand.appendChild(mark);
        brand.appendChild(el('span', '', branding.panelName));
        side.appendChild(brand);

        var card = el('div', 'mc-side-server');
        card.appendChild(el('strong', '', (serverMeta && serverMeta.name) || 'Server'));
        card.appendChild(el('small', '', uuid));
        side.appendChild(card);

        var nav = el('nav');
        nav.appendChild(el('div', 'mc-nav-label', 'Server'));

        var base = '/server/' + uuid;

        Array.prototype.slice.call(tabs.querySelectorAll('a')).forEach(function (tab) {
            var href = tab.getAttribute('href') || '';
            if (href.indexOf('/server/') !== 0) return;
            var label = (tab.textContent || '').trim();
            if (!label) return;
            var key = label.toLowerCase().replace(/[^a-z]/g, '');
            var active = href.replace(/\/$/, '') === here;
            var link = navItem(href, label, key, active);
            link.setAttribute('data-mc-tab', href);
            // Plugins sits after the last stock tab, like the plugins page.
            nav.appendChild(link);
            if (key === 'settings') {
                nav.appendChild(navItem(base + '/plugins', 'Plugins', 'plugins', here === base + '/plugins'));
            }
        });

        nav.appendChild(el('div', 'mc-nav-label', 'Panel'));
        nav.appendChild(navItem('/', 'Dashboard', 'dashboard', here === '' || here === '/'));
        nav.appendChild(navItem('/account', 'Account', 'account', here === '/account'));
        side.appendChild(nav);

        var foot = el('div', 'mc-side-foot', (serverMeta && serverMeta.user) || '');
        side.appendChild(foot);

        if (!serverMeta) loadServerMeta(uuid);
    }

    // Labels the SPA stat cards so the CSS can show the custom CPU, memory,
    // disk, address, uptime and network icons.
    function styleStats() {
        var cards = document.querySelectorAll('[class*="style-module_V4CSEpa4"]');
        Array.prototype.forEach.call(cards, function (card) {
            if (card.hasAttribute('data-mc-stat')) return;
            var text = card.querySelector('p') ? card.querySelector('p').textContent.toLowerCase() : '';
            var key = '';
            if (/cpu/.test(text)) key = 'cpu';
            else if (/memory|ram/.test(text)) key = 'memory';
            else if (/disk/.test(text)) key = 'disk';
            else if (/address|ip/.test(text)) key = 'ip';
            else if (/uptime/.test(text)) key = 'uptime';
            else if (/network/.test(text)) key = 'network';
            if (key) card.setAttribute('data-mc-stat', key);
        });
    }

    function styleFooter() {
        var links = document.querySelectorAll('#app a[href*="pterodactyl.io"]');
        links.forEach(function (link) {
            if (link.dataset.mcBranded) return;
            link.dataset.mcBranded = '1';
            link.textContent = branding.footerText || branding.panelName;
            if (branding.communityUrl || branding.supportUrl) {
                link.href = branding.communityUrl || branding.supportUrl;
            }
        });
    }

    function apply() {
        if (!branding) return;
        styleLogo();
        styleFooter();
        styleServerNav();
        styleServerShell();
        styleStats();
        if (document.body.classList.contains('bg-neutral-900')) styleLogin();
    }

    var pending = null;
    function schedule() {
        if (pending) return;
        pending = setTimeout(function () {
            pending = null;
            apply();
        }, 60);
    }

    function start() {
        if (branding) {
            apply();
            return;
        }
        fetch('/api/theme/branding', { credentials: 'same-origin' })
            .then(function (r) {
                return r.ok ? r.json() : null;
            })
            .then(function (data) {
                if (!data) return;
                branding = data;
                if (branding.panelName) document.title = branding.panelName;
                var favicon = document.querySelector('link[rel="icon"]');
                if (favicon && branding.faviconUrl) favicon.href = branding.faviconUrl;
                apply();
                new MutationObserver(schedule).observe(document.getElementById('app') || document.body, {
                    childList: true,
                    subtree: true,
                });
            })
            .catch(function () {
                /* branding is optional; never break the panel */
            });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
