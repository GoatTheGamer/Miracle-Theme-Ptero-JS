import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Request, Response, Router } from 'express';
import multer from 'multer';
import { config } from '../config/index';
import { requireAdmin } from '../middleware/auth';
import {
    PRESETS,
    appearanceCssVars,
    DEFAULT_APPEARANCE,
} from './presets';
import {
    loadAppearance,
    loadPreviousAppearance,
    resetAppearance,
    restorePreviousAppearance,
    saveAppearance,
    themeAssetVersion,
} from './service';

const router = Router();

export const BRANDING_DIR = path.join(config.paths.storageDir, 'branding');
fs.mkdirSync(BRANDING_DIR, { recursive: true });

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1 },
});

const IMAGE_TYPES: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/webp': '.webp',
};

function detectImageExt(buf: Buffer): string | null {
    if (buf.length < 12) return null;
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return '.png';
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return '.webp';
    return null;
}

/** Public: generated theme stylesheet, built from the saved appearance settings. */
router.get('/themes/miracle/theme.css', async (_req: Request, res: Response) => {
    const settings = await loadAppearance();
    const vars = appearanceCssVars(settings);
    const lines = Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`);
    const loginBg = settings.login.backgroundUrl || settings.branding.loginBackgroundUrl;
    const dashBg = settings.branding.dashboardBackgroundUrl;

    const body =
        `:root {\n${lines.join('\n')}\n  --mc-motion: ${settings.theme.motion};\n` +
        `  --mc-effects: ${settings.theme.effects ? '1' : '0'};\n` +
        `  --mc-login-bg: ${loginBg ? `url("${loginBg.replace(/"/g, '%22')}")` : 'none'};\n` +
        `  --mc-dashboard-bg: ${dashBg ? `url("${dashBg.replace(/"/g, '%22')}")` : 'none'};\n}\n`;

    res.setHeader('Content-Type', 'text/css; charset=utf-8');
    // The URL carries the appearance version, so revalidate instead of caching.
    res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    res.send(body);
});

/** Public: branding data for the SPA shell and the theme script. */
router.get('/api/theme/branding', async (_req: Request, res: Response) => {
    const settings = await loadAppearance();
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json({
        panelName: settings.branding.panelName,
        tagline: settings.branding.tagline,
        logoUrl: settings.branding.logoUrl,
        logoMarkUrl: settings.branding.logoMarkUrl,
        faviconUrl: settings.branding.faviconUrl,
        footerText: settings.branding.footerText,
        supportUrl: settings.branding.supportUrl,
        docsUrl: settings.branding.docsUrl,
        communityUrl: settings.branding.communityUrl,
        contactEmail: settings.branding.contactEmail,
        login: {
            heading: settings.login.heading,
            subtitle: settings.login.subtitle,
            announcement: settings.login.announceEnabled ? settings.login.announcement : '',
        },
        theme: {
            preset: settings.theme.preset,
            allowLightMode: settings.theme.allowLightMode,
        },
    });
});

/** Public: uploaded branding assets (server-side validated, random names). */
router.get('/branding/:file', (req: Request, res: Response) => {
    const name = path.basename(String(req.params.file || ''));
    if (!/^[a-f0-9]{24}\.(png|jpg|webp)$/.test(name)) {
        res.status(404).end();
        return;
    }
    const full = path.join(BRANDING_DIR, name);
    if (!full.startsWith(BRANDING_DIR + path.sep) || !fs.existsSync(full)) {
        res.status(404).end();
        return;
    }
    res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    res.sendFile(full);
});

// ---------------------------------------------------------------------------
// Admin routes
// ---------------------------------------------------------------------------

router.get('/admin/appearance', requireAdmin, async (req: Request, res: Response) => {
    const settings = await loadAppearance();
    const hasPrevious = Boolean(await loadPreviousAppearance());
    const flashError = String(req.cookies?.['pterodactyl_flash_error'] || '');
    const flashSuccess = String(req.cookies?.['pterodactyl_flash_success'] || '');
    // Clear flash cookies before the response is written.
    if (flashError) res.clearCookie('pterodactyl_flash_error', { path: '/' });
    if (flashSuccess) res.clearCookie('pterodactyl_flash_success', { path: '/' });
    res.render('admin/appearance', {
        title: 'Appearance',
        activeNav: 'appearance',
        siteName: settings.branding.panelName,
        appVersion: config.appVersion,
        currentUser: req.user!,
        gravatarUrl: `https://www.gravatar.com/avatar/${crypto
            .createHash('md5')
            .update((req.user!.email || '').trim().toLowerCase())
            .digest('hex')}?s=64&d=mp`,
        flashError,
        flashSuccess,
        csrfToken: String(req.cookies?.['XSRF-TOKEN'] || ''),
        settings,
        presets: PRESETS,
        defaults: DEFAULT_APPEARANCE,
        hasPrevious,
        themeVersion: themeAssetVersion(),
    });
});

router.post('/admin/appearance', requireAdmin, async (req: Request, res: Response) => {
    const payload = {
        branding: req.body?.branding,
        theme: req.body?.theme,
        login: req.body?.login,
    };
    const result = await saveAppearance(payload, {
        id: req.user!.id,
        username: req.user!.username,
        ip: req.ip,
    });
    if (!result.ok) {
        res.cookie('pterodactyl_flash_error', result.error, { httpOnly: false, path: '/', maxAge: 30_000 });
        res.redirect('/admin/appearance');
        return;
    }
    res.cookie('pterodactyl_flash_success', 'Appearance saved. It applies to every user.', {
        httpOnly: false,
        path: '/',
        maxAge: 30_000,
    });
    res.redirect('/admin/appearance');
});

router.post('/admin/appearance/reset', requireAdmin, async (req: Request, res: Response) => {
    await resetAppearance({ id: req.user!.id, username: req.user!.username, ip: req.ip });
    res.cookie('pterodactyl_flash_success', 'Appearance reset to Miracle Cloud defaults.', {
        httpOnly: false,
        path: '/',
        maxAge: 30_000,
    });
    res.redirect('/admin/appearance');
});

router.post('/admin/appearance/restore', requireAdmin, async (req: Request, res: Response) => {
    const restored = await restorePreviousAppearance({
        id: req.user!.id,
        username: req.user!.username,
        ip: req.ip,
    });
    res.cookie(
        restored ? 'pterodactyl_flash_success' : 'pterodactyl_flash_error',
        restored ? 'Previous appearance restored.' : 'There is no previous appearance to restore.',
        { httpOnly: false, path: '/', maxAge: 30_000 }
    );
    res.redirect('/admin/appearance');
});

/** Upload a branding image (PNG, JPEG or WebP, max 2 MB). SVG is rejected on purpose. */
router.post('/admin/appearance/upload', requireAdmin, upload.single('file'), (req: Request, res: Response) => {
    const file = req.file;
    if (!file) {
        res.status(400).json({ errors: [{ detail: 'No file received.' }] });
        return;
    }
    const ext = detectImageExt(file.buffer);
    if (!ext || !IMAGE_TYPES[file.mimetype]) {
        res.status(422).json({ errors: [{ detail: 'Only PNG, JPEG or WebP images are accepted.' }] });
        return;
    }
    const name = `${crypto.randomBytes(12).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(BRANDING_DIR, name), file.buffer);
    res.json({ url: `/branding/${name}` });
});

export default router;
