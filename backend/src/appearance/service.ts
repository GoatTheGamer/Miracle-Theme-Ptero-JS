import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/index';
import { db } from '../database/connection';
import { logActivity } from '../services/activityService';
import {
    AppearanceSettings,
    DEFAULT_APPEARANCE,
    sanitizeAppearance,
} from './presets';

const KEY_BRANDING = 'settings:appearance:branding';
const KEY_THEME = 'settings:appearance:theme';
const KEY_LOGIN = 'settings:appearance:login';
const KEY_UPDATED_AT = 'settings:appearance:updated_at';
const KEY_UPDATED_BY = 'settings:appearance:updated_by';
const KEY_BACKUP = 'settings:appearance:previous';

const CACHE_TTL_MS = 5_000;
let cache: { at: number; value: AppearanceSettings } | null = null;

function parseJson(value: string | null | undefined): Record<string, unknown> {
    if (!value) return {};
    try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
        return {};
    }
}

async function readKey(key: string): Promise<string | null> {
    const row = await db.queryOne<{ value: string }>('SELECT value FROM settings WHERE `key` = ?', [key]);
    return row?.value ?? null;
}

async function writeKey(key: string, value: string): Promise<void> {
    const exists = await db.queryOne<{ id: number }>('SELECT id FROM settings WHERE `key` = ?', [key]);
    if (exists) {
        await db.execute('UPDATE settings SET value = ? WHERE `key` = ?', [value, key]);
    } else {
        await db.execute('INSERT INTO settings (`key`, value) VALUES (?, ?)', [key, value]);
    }
}

export async function loadAppearance(force = false): Promise<AppearanceSettings> {
    if (!force && cache && Date.now() - cache.at < CACHE_TTL_MS) {
        return cache.value;
    }

    const [branding, theme, login, updatedAt, updatedBy] = await Promise.all([
        readKey(KEY_BRANDING),
        readKey(KEY_THEME),
        readKey(KEY_LOGIN),
        readKey(KEY_UPDATED_AT),
        readKey(KEY_UPDATED_BY),
    ]);

    const merged = sanitizeAppearance(
        { branding: parseJson(branding), theme: parseJson(theme), login: parseJson(login) },
        DEFAULT_APPEARANCE
    );
    merged.updatedAt = updatedAt || null;
    merged.updatedBy = updatedBy || null;

    cache = { at: Date.now(), value: merged };
    return merged;
}

export function invalidateAppearanceCache(): void {
    cache = null;
}

let assetVersionCache: { at: number; version: string } | null = null;

/**
 * Cache-busting version for the Miracle theme files. It changes whenever a theme
 * file or the saved appearance changes, so browsers pick up edits at once.
 */
export function themeAssetVersion(): string {
    if (assetVersionCache && Date.now() - assetVersionCache.at < 15_000) {
        return assetVersionCache.version;
    }
    const hash = crypto.createHash('sha1');
    for (const file of ['miracle.css', 'admin.css', 'miracle.js']) {
        try {
            const stat = fs.statSync(path.join(config.paths.frontendPublicDir, 'themes/miracle', file));
            hash.update(`${file}:${stat.size}:${stat.mtimeMs}`);
        } catch {
            hash.update(`${file}:missing`);
        }
    }
    if (cache) hash.update(JSON.stringify(cache.value.branding) + JSON.stringify(cache.value.theme));
    const version = hash.digest('hex').slice(0, 12);
    assetVersionCache = { at: Date.now(), version };
    return version;
}

export async function loadPreviousAppearance(): Promise<AppearanceSettings | null> {
    const raw = await readKey(KEY_BACKUP);
    if (!raw) return null;
    const parsed = parseJson(raw);
    if (!parsed.branding) return null;
    return sanitizeAppearance(parsed, DEFAULT_APPEARANCE);
}

export async function saveAppearance(
    input: unknown,
    actor: { id: number; username: string; ip?: string | null }
): Promise<{ ok: true; settings: AppearanceSettings } | { ok: false; error: string }> {
    const current = await loadAppearance(true);
    const next = sanitizeAppearance(input, current);

    if (!next.branding.panelName) {
        return { ok: false, error: 'Panel name is required.' };
    }

    next.updatedAt = new Date().toISOString();
    next.updatedBy = actor.username;

    // Keep one previous snapshot so an administrator can restore the last good state.
    await writeKey(
        KEY_BACKUP,
        JSON.stringify({ branding: current.branding, theme: current.theme, login: current.login })
    );
    await writeKey(KEY_BRANDING, JSON.stringify(next.branding));
    await writeKey(KEY_THEME, JSON.stringify(next.theme));
    await writeKey(KEY_LOGIN, JSON.stringify(next.login));
    await writeKey(KEY_UPDATED_AT, next.updatedAt);
    await writeKey(KEY_UPDATED_BY, next.updatedBy);

    // The panel name is also read by the legacy settings screen and the SPA shell.
    await writeKey('settings:app:name', next.branding.panelName);

    invalidateAppearanceCache();

    await logActivity({
        event: 'settings:appearance:update',
        ip: actor.ip || null,
        actorId: actor.id,
        properties: {
            preset: next.theme.preset,
            panelName: next.branding.panelName,
        },
        description: `Appearance updated by ${actor.username}`,
    });

    return { ok: true, settings: next };
}

export async function resetAppearance(actor: {
    id: number;
    username: string;
    ip?: string | null;
}): Promise<AppearanceSettings> {
    const current = await loadAppearance(true);
    await writeKey(
        KEY_BACKUP,
        JSON.stringify({ branding: current.branding, theme: current.theme, login: current.login })
    );

    const defaults: AppearanceSettings = {
        ...DEFAULT_APPEARANCE,
        updatedAt: new Date().toISOString(),
        updatedBy: actor.username,
    };
    await writeKey(KEY_BRANDING, JSON.stringify(defaults.branding));
    await writeKey(KEY_THEME, JSON.stringify(defaults.theme));
    await writeKey(KEY_LOGIN, JSON.stringify(defaults.login));
    await writeKey(KEY_UPDATED_AT, defaults.updatedAt!);
    await writeKey(KEY_UPDATED_BY, actor.username);
    await writeKey('settings:app:name', defaults.branding.panelName);
    invalidateAppearanceCache();

    await logActivity({
        event: 'settings:appearance:reset',
        ip: actor.ip || null,
        actorId: actor.id,
        description: `Appearance reset to defaults by ${actor.username}`,
    });

    return defaults;
}

export async function restorePreviousAppearance(actor: {
    id: number;
    username: string;
    ip?: string | null;
}): Promise<boolean> {
    const previous = await loadPreviousAppearance();
    if (!previous) return false;
    const result = await saveAppearance(previous, actor);
    return result.ok;
}
