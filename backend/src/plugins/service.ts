import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/index';
import { db } from '../database/connection';
import { logger } from '../utils/logger';
import { logActivity } from '../services/activityService';
import { resolveServerPath } from '../files/pathSafety';
import {
    PluginArtifact,
    PluginSource,
    downloadArtifact,
    resolveCurseForgeArtifact,
    resolveModrinthArtifact,
    resolveSpigotArtifact,
} from './sources';

/** Server software that loads Bukkit-style plugins from `plugins/`. */
export const PLUGIN_CAPABLE_SOFTWARE = new Set(['paper', 'purpur', 'spigot', 'folia', 'bukkit']);

export interface PluginServerContext {
    id: number;
    uuid: string;
    uuidShort: string;
    name: string;
    software: string;
    mcVersion: string;
    state: string;
    pluginCapable: boolean;
    pluginsDir: string;
}

export interface InstalledPlugin {
    fileName: string;
    sizeBytes: number;
    modifiedAt: string;
    source?: PluginSource | 'upload';
    title?: string;
    version?: string;
    projectId?: string;
    installedAt?: string;
    sha1?: string;
}

const MANIFEST_DIR = '.miracle';
const MANIFEST_FILE = 'plugins.json';

export function getServerDir(uuid: string): string {
    return path.join(config.paths.serversDir, uuid);
}

export function getPluginsDir(uuid: string): string {
    return path.join(getServerDir(uuid), 'plugins');
}

export async function loadPluginContext(serverUuid: string): Promise<PluginServerContext> {
    const server = await db.queryOne<any>(
        `SELECT s.id, s.uuid, s.uuidShort, s.name, s.status, e.software_type AS software
         FROM servers s JOIN eggs e ON e.id = s.egg_id
         WHERE s.uuid = ? OR s.uuidShort = ?`,
        [serverUuid, serverUuid]
    );
    if (!server) throw new Error('Server not found');

    const versionRow = await db.queryOne<{ variable_value: string }>(
        `SELECT sv.variable_value FROM server_variables sv
         JOIN egg_variables ev ON ev.id = sv.variable_id
         WHERE sv.server_id = ? AND ev.env_variable = 'MINECRAFT_VERSION'`,
        [server.id]
    );

    const serverDir = getServerDir(server.uuid);
    let mcVersion = (versionRow?.variable_value || '').trim();
    if ((!mcVersion || mcVersion === 'latest') && fs.existsSync(path.join(serverDir, '.mc-version'))) {
        try {
            mcVersion = fs.readFileSync(path.join(serverDir, '.mc-version'), 'utf8').trim();
        } catch {
            /* ignore */
        }
    }

    const software = String(server.software || '').toLowerCase();
    return {
        id: server.id,
        uuid: server.uuid,
        uuidShort: server.uuidShort,
        name: server.name,
        software,
        mcVersion: mcVersion || 'unknown',
        state: server.status === 'suspended' ? 'suspended' : 'offline',
        pluginCapable: PLUGIN_CAPABLE_SOFTWARE.has(software),
        pluginsDir: getPluginsDir(server.uuid),
    };
}

/** Live process state wins over the database value. */
export async function serverIsRunning(serverId: number, uuid: string): Promise<boolean> {
    const { processManager } = await import('../processes/ServerProcessManager');
    const state = processManager.getState(uuid);
    return state !== 'offline';
}

function manifestPath(serverDir: string): string {
    return path.join(serverDir, MANIFEST_DIR, MANIFEST_FILE);
}

type ManifestEntry = Omit<InstalledPlugin, 'fileName' | 'sizeBytes' | 'modifiedAt'>;

function readManifest(serverDir: string): Record<string, ManifestEntry> {
    try {
        const raw = fs.readFileSync(manifestPath(serverDir), 'utf8');
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function writeManifest(serverDir: string, data: Record<string, ManifestEntry>): void {
    const dir = path.join(serverDir, MANIFEST_DIR);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(manifestPath(serverDir), JSON.stringify(data, null, 2), { mode: 0o600 });
}

export function listInstalledPlugins(ctx: PluginServerContext): InstalledPlugin[] {
    const serverDir = getServerDir(ctx.uuid);
    const manifest = readManifest(serverDir);
    const dir = ctx.pluginsDir;
    if (!fs.existsSync(dir)) return [];

    const out: InstalledPlugin[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isFile() || !/\.jar$/i.test(entry.name)) continue;
        const full = path.join(dir, entry.name);
        let size = 0;
        let modified = new Date().toISOString();
        try {
            const stat = fs.statSync(full);
            size = stat.size;
            modified = stat.mtime.toISOString();
        } catch {
            /* ignore */
        }
        const meta = manifest[entry.name];
        out.push({
            fileName: entry.name,
            sizeBytes: size,
            modifiedAt: modified,
            ...(meta || {}),
        });
    }
    return out.sort((a, b) => a.fileName.localeCompare(b.fileName));
}

function safeJarName(raw: string): string {
    const base = path.basename(String(raw || 'plugin.jar')).replace(/[^A-Za-z0-9._-]/g, '-');
    const cleaned = base.replace(/-+/g, '-').replace(/^[-.]+/, '');
    if (!/\.jar$/i.test(cleaned)) {
        return `${cleaned || 'plugin'}.jar`;
    }
    return cleaned.slice(0, 120);
}

function uniqueName(dir: string, fileName: string): string {
    if (!fs.existsSync(path.join(dir, fileName))) return fileName;
    const ext = path.extname(fileName);
    const stem = fileName.slice(0, fileName.length - ext.length);
    for (let i = 1; i < 50; i++) {
        const candidate = `${stem}-${i}${ext}`;
        if (!fs.existsSync(path.join(dir, candidate))) return candidate;
    }
    throw new Error('Too many files with that name');
}

const ALLOWED_HOSTS: Record<string, RegExp> = {
    modrinth: /^(cdn\.modrinth\.com|.*\.modrinth\.com)$/i,
    spigot: /^(api\.spiget\.org|www\.spigotmc\.org|.*\.spigotmc\.org)$/i,
    curseforge: /^(edge\.forgecdn\.net|mediafilez\.forgecdn\.net|www\.curseforge\.com)$/i,
};

export async function resolveArtifact(
    source: PluginSource,
    projectId: string,
    ctx: PluginServerContext
): Promise<PluginArtifact> {
    if (source === 'modrinth') {
        const loader = ctx.software === 'spigot' ? 'spigot' : ctx.software === 'folia' ? 'folia' : 'paper';
        return resolveModrinthArtifact(projectId, loader, ctx.mcVersion);
    }
    if (source === 'spigot') {
        return resolveSpigotArtifact(projectId);
    }
    if (source === 'curseforge') {
        const key = await getCurseForgeKey();
        return resolveCurseForgeArtifact(key, projectId, ctx.mcVersion);
    }
    throw new Error('Unknown plugin source');
}

export async function getCurseForgeKey(): Promise<string> {
    const row = await db.queryOne<{ value: string }>(
        "SELECT value FROM settings WHERE `key` = 'settings:plugins:curseforge_key'"
    );
    return (row?.value || process.env.CURSEFORGE_API_KEY || '').trim();
}

export interface InstallResult {
    fileName: string;
    replaced: boolean;
    restartRequired: boolean;
}

export async function installPlugin(opts: {
    ctx: PluginServerContext;
    source: PluginSource;
    projectId: string;
    title?: string;
    expectedFileName?: string;
    actor: { id: number; username: string; ip?: string | null };
}): Promise<InstallResult> {
    const { ctx } = opts;

    if (!ctx.pluginCapable) {
        throw new Error(
            `This server runs "${ctx.software}", which does not load Bukkit, Spigot or Paper plugins.`
        );
    }
    if (await serverIsRunning(ctx.id, ctx.uuid)) {
        throw new Error('Stop the server before installing a plugin. The panel never restarts a server silently.');
    }

    const artifact = await resolveArtifact(opts.source, opts.projectId, ctx);
    const download = await downloadArtifact(artifact, ALLOWED_HOSTS[opts.source]);

    const serverDir = getServerDir(ctx.uuid);
    // The server root must exist before path safety can resolve real paths.
    fs.mkdirSync(serverDir, { recursive: true });
    const pluginsDir = resolveServerPath(serverDir, 'plugins');
    fs.mkdirSync(pluginsDir, { recursive: true });

    let fileName = safeJarName(opts.expectedFileName || artifact.fileName);
    const manifest = readManifest(serverDir);

    // Update in place when the same project is already installed.
    const existing = Object.entries(manifest).find(
        ([, meta]) => meta.projectId === opts.projectId && meta.source === opts.source
    );
    let replaced = false;
    if (existing) {
        fileName = existing[0];
        replaced = true;
    } else {
        fileName = uniqueName(pluginsDir, fileName);
    }

    const target = resolveServerPath(serverDir, path.posix.join('plugins', fileName));
    const tmp = `${target}.part`;
    fs.writeFileSync(tmp, download.buffer, { mode: 0o644 });
    fs.renameSync(tmp, target);

    manifest[fileName] = {
        source: opts.source,
        title: opts.title || artifact.fileName,
        version: artifact.versionLabel || '',
        projectId: opts.projectId,
        installedAt: new Date().toISOString(),
        sha1: download.sha1,
    };
    writeManifest(serverDir, manifest);

    logger.info('Plugin installed', { server: ctx.uuid, source: opts.source, file: fileName });
    await logActivity({
        event: 'server:plugin:install',
        ip: opts.actor.ip || null,
        actorId: opts.actor.id,
        subjectType: 'server',
        subjectId: ctx.id,
        description: `Installed ${opts.title || fileName} (${opts.source}) on ${ctx.name}`,
        properties: { fileName, source: opts.source, projectId: opts.projectId, replaced },
    });

    return { fileName, replaced, restartRequired: true };
}

export async function saveUploadedPlugin(opts: {
    ctx: PluginServerContext;
    file: { originalname: string; buffer: Buffer };
    actor: { id: number; username: string; ip?: string | null };
}): Promise<InstallResult> {
    const { ctx, file } = opts;
    if (!ctx.pluginCapable) {
        throw new Error(`This server runs "${ctx.software}", which does not load plugins.`);
    }
    if (await serverIsRunning(ctx.id, ctx.uuid)) {
        throw new Error('Stop the server before uploading a plugin.');
    }
    if (!file.buffer || file.buffer.length < 4 || file.buffer[0] !== 0x50 || file.buffer[1] !== 0x4b) {
        throw new Error('The uploaded file is not a JAR archive');
    }
    if (file.buffer.length > 80 * 1024 * 1024) {
        throw new Error('The upload is larger than the 80 MB plugin limit');
    }

    const serverDir = getServerDir(ctx.uuid);
    fs.mkdirSync(serverDir, { recursive: true });
    const pluginsDir = resolveServerPath(serverDir, 'plugins');
    fs.mkdirSync(pluginsDir, { recursive: true });
    const fileName = uniqueName(pluginsDir, safeJarName(file.originalname));
    const target = resolveServerPath(serverDir, path.posix.join('plugins', fileName));
    fs.writeFileSync(target, file.buffer, { mode: 0o644 });

    const manifest = readManifest(serverDir);
    manifest[fileName] = {
        source: 'upload',
        title: fileName,
        version: '',
        projectId: '',
        installedAt: new Date().toISOString(),
    };
    writeManifest(serverDir, manifest);

    await logActivity({
        event: 'server:plugin:upload',
        ip: opts.actor.ip || null,
        actorId: opts.actor.id,
        subjectType: 'server',
        subjectId: ctx.id,
        description: `Uploaded plugin ${fileName} to ${ctx.name}`,
        properties: { fileName },
    });

    return { fileName, replaced: false, restartRequired: true };
}

export async function removePlugin(opts: {
    ctx: PluginServerContext;
    fileName: string;
    actor: { id: number; username: string; ip?: string | null };
}): Promise<void> {
    const { ctx } = opts;
    if (await serverIsRunning(ctx.id, ctx.uuid)) {
        throw new Error('Stop the server before removing a plugin.');
    }
    const name = path.basename(String(opts.fileName || ''));
    if (!/\.jar$/i.test(name)) {
        throw new Error('Only plugin JAR files can be removed from this page');
    }
    const serverDir = getServerDir(ctx.uuid);
    const target = resolveServerPath(serverDir, path.posix.join('plugins', name), true);
    fs.rmSync(target, { force: true });

    const manifest = readManifest(serverDir);
    delete manifest[name];
    writeManifest(serverDir, manifest);

    await logActivity({
        event: 'server:plugin:remove',
        ip: opts.actor.ip || null,
        actorId: opts.actor.id,
        subjectType: 'server',
        subjectId: ctx.id,
        description: `Removed plugin ${name} from ${ctx.name}`,
        properties: { fileName: name },
    });
}
