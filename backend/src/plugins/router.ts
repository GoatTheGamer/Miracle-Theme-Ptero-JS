import path from 'node:path';
import { Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { loadAppearance, themeAssetVersion } from '../appearance/service';
import { getUserServerPermissions, hasPermission } from '../auth/permissions';
import { config } from '../config/index';
import { db } from '../database/connection';
import { gravatarUrl } from '../api/transformers';
import { ensureCsrfCookie, formatApiError, requireAuth, requireServerAccess } from '../middleware/auth';
import {
    getCurseForgeKey,
    installPlugin,
    listInstalledPlugins,
    loadPluginContext,
    removePlugin,
    saveUploadedPlugin,
    serverIsRunning,
} from './service';
import { PluginSource, searchCurseForge, searchModrinth, searchSpigot } from './sources';

const router = Router();

const searchLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
        res.status(429).json(
            formatApiError(429, 'TooManyRequestsHttpException', 'Too many searches. Please wait a minute.')
        );
    },
});

const installLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
        res.status(429).json(
            formatApiError(429, 'TooManyRequestsHttpException', 'Too many plugin actions. Please wait a minute.')
        );
    },
});

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 80 * 1024 * 1024, files: 1 },
});

function apiError(res: Response, message: string, status = 422, code = 'PluginManagerException'): void {
    res.status(status).json(formatApiError(status, code, message));
}

function actor(req: Request) {
    return { id: req.user!.id, username: req.user!.username, ip: req.ip };
}

/* ------------------------------------------------------------------ page view */

router.get('/server/:server/plugins', requireAuth, async (req: Request, res: Response) => {
    const param = String(req.params.server || '');
    const server = await db.queryOne<any>(
        `SELECT s.*, n.name AS node_name, e.name AS egg_name, e.software_type AS software
         FROM servers s
         JOIN nodes n ON n.id = s.node_id
         JOIN eggs e ON e.id = s.egg_id
         WHERE s.uuid = ? OR s.uuidShort = ?`,
        [param, param]
    );
    if (!server) {
        res.status(404).send('Server not found.');
        return;
    }

    const perms = await getUserServerPermissions(req.user!, server);
    if (!perms) {
        res.status(403).send('You do not have access to this server.');
        return;
    }

    const ctx = await loadPluginContext(server.uuid);
    const appearance = await loadAppearance();
    const csrfToken = ensureCsrfCookie(req, res);
    const canManage = hasPermission(perms, 'file.update');

    res.setHeader('Cache-Control', 'no-store');
    res.render('server/plugins', {
        title: 'Plugins',
        siteName: appearance.branding.panelName,
        appearance,
        themeVersion: themeAssetVersion(),
        csrfToken,
        currentUser: req.user!,
        gravatarUrl: gravatarUrl(req.user!.email),
        server: {
            id: server.id,
            uuid: server.uuid,
            uuidShort: server.uuidShort,
            name: server.name,
            description: server.description || '',
            software: ctx.software,
            mcVersion: ctx.mcVersion,
            pluginCapable: ctx.pluginCapable,
            status: server.status || null,
        },
        canManage,
        maxUploadMb: 80,
        engineVersion: config.appVersion,
    });
});

/* ---------------------------------------------------------------------- APIs */

async function contextFor(req: Request) {
    return loadPluginContext(String(req.params.server));
}

router.get('/api/client/servers/:server/plugins/installed', requireServerAccess('file.read'), async (req, res) => {
    try {
        const ctx = await contextFor(req);
        const running = await serverIsRunning(ctx.id, ctx.uuid);
        res.json({
            object: 'list',
            data: listInstalledPlugins(ctx),
            meta: {
                pluginCapable: ctx.pluginCapable,
                software: ctx.software,
                mcVersion: ctx.mcVersion,
                running,
            },
        });
    } catch (err) {
        apiError(res, (err as Error).message, 400);
    }
});

router.get('/api/client/servers/:server/plugins/search', requireServerAccess('file.read'), searchLimiter, async (req, res) => {
    try {
        const ctx = await contextFor(req);
        const source = String(req.query.source || 'modrinth').toLowerCase() as PluginSource;
        const query = String(req.query.q || '').trim().slice(0, 80);
        const page = Math.max(1, Math.min(50, Number(req.query.page || 1)));
        const pageSize = 12;

        if (!['modrinth', 'spigot', 'curseforge'].includes(source)) {
            apiError(res, 'Unknown plugin source');
            return;
        }

        if (source === 'modrinth') {
            res.json(await searchModrinth({ query, page, pageSize, mcVersion: ctx.mcVersion, loader: ctx.pluginCapable ? ctx.software : undefined }));
            return;
        }
        if (source === 'spigot') {
            res.json(await searchSpigot({ query, page, pageSize }));
            return;
        }

        const key = await getCurseForgeKey();
        res.json(await searchCurseForge(key, { query, page, pageSize, mcVersion: ctx.mcVersion }));
    } catch (err) {
        apiError(res, (err as Error).message, 502, 'PluginSourceException');
    }
});

router.post('/api/client/servers/:server/plugins/install', requireServerAccess('file.update'), installLimiter, async (req, res) => {
    try {
        const ctx = await contextFor(req);
        const source = String(req.body?.source || '').toLowerCase() as PluginSource;
        const projectId = String(req.body?.projectId || '').trim();
        const title = String(req.body?.title || '').slice(0, 120);
        if (!['modrinth', 'spigot', 'curseforge'].includes(source) || !projectId) {
            apiError(res, 'A source and project id are required.');
            return;
        }
        const result = await installPlugin({ ctx, source, projectId, title, actor: actor(req) });
        res.json({ object: 'plugin_install', attributes: result });
    } catch (err) {
        apiError(res, (err as Error).message, 422);
    }
});

router.post(
    '/api/client/servers/:server/plugins/upload',
    requireServerAccess('file.update'),
    installLimiter,
    upload.single('file'),
    async (req, res) => {
        try {
            if (!req.file) {
                apiError(res, 'No file received.');
                return;
            }
            const ctx = await contextFor(req);
            const result = await saveUploadedPlugin({ ctx, file: req.file, actor: actor(req) });
            res.json({ object: 'plugin_install', attributes: result });
        } catch (err) {
            apiError(res, (err as Error).message, 422);
        }
    }
);

router.delete('/api/client/servers/:server/plugins/:file', requireServerAccess('file.update'), async (req, res) => {
    try {
        const ctx = await contextFor(req);
        await removePlugin({ ctx, fileName: String(req.params.file || ''), actor: actor(req) });
        res.status(204).end();
    } catch (err) {
        apiError(res, (err as Error).message, 422);
    }
});

export default router;
