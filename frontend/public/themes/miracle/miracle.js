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
