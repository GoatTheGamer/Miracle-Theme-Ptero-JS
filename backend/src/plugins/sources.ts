/**
 * Plugin discovery sources.
 *
 * Only metadata and download URLs are handled here. Nothing is executed.
 * Downloads always happen through the panel backend, never in the browser.
 */
import crypto from 'node:crypto';

export type PluginSource = 'modrinth' | 'spigot' | 'curseforge';

export interface PluginHit {
    source: PluginSource;
    id: string;
    title: string;
    description: string;
    author: string;
    iconUrl: string | null;
    downloads: number;
    categories: string[];
    url: string;
}

export interface PluginSearchResult {
    hits: PluginHit[];
    total: number;
    page: number;
    pageSize: number;
    notice?: string;
}

export interface PluginArtifact {
    fileName: string;
    downloadUrl: string;
    /** Expected digest, when the source publishes one. */
    hash?: { algorithm: 'sha512' | 'sha1' | 'md5'; digest: string };
    sizeBytes?: number;
    versionLabel?: string;
}

const USER_AGENT = 'MiracleCloud/1.0 (pterodactyl-node; +https://github.com/JishnuTheGamer/ptero-js)';
const TIMEOUT_MS = 15_000;

async function fetchJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers },
            signal: controller.signal,
        });
        if (!res.ok) {
            throw new Error(`Source returned HTTP ${res.status}`);
        }
        return (await res.json()) as T;
    } finally {
        clearTimeout(timer);
    }
}

/* ------------------------------------------------------------------ Modrinth */

interface ModrinthSearchResponse {
    hits: Array<{
        project_id: string;
        slug: string;
        title: string;
        description: string;
        author: string;
        icon_url: string | null;
        downloads: number;
        categories: string[];
        loaders?: string[];
    }>;
    total_hits: number;
}

export async function searchModrinth(opts: {
    query: string;
    page: number;
    pageSize: number;
    mcVersion?: string;
    loader?: string;
}): Promise<PluginSearchResult> {
    const facets: string[][] = [['project_type:plugin']];
    if (opts.loader) facets.push([`categories:${opts.loader}`]);
    if (opts.mcVersion && /^\d+\.\d+(\.\d+)?$/.test(opts.mcVersion)) {
        facets.push([`versions:${opts.mcVersion}`]);
    }
    const params = new URLSearchParams({
        query: opts.query,
        limit: String(opts.pageSize),
        offset: String((opts.page - 1) * opts.pageSize),
        index: opts.query ? 'relevance' : 'downloads',
        facets: JSON.stringify(facets),
    });
    const data = await fetchJson<ModrinthSearchResponse>(`https://api.modrinth.com/v2/search?${params}`);
    return {
        hits: (data.hits || []).map((hit) => ({
            source: 'modrinth' as const,
            id: hit.project_id,
            title: hit.title,
            description: hit.description,
            author: hit.author,
            iconUrl: hit.icon_url,
            downloads: hit.downloads,
            categories: hit.categories || [],
            url: `https://modrinth.com/plugin/${hit.slug || hit.project_id}`,
        })),
        total: data.total_hits || 0,
        page: opts.page,
        pageSize: opts.pageSize,
    };
}

/** Picks a Bukkit-family file for the given server software and Minecraft version. */
export async function resolveModrinthArtifact(
    projectId: string,
    loader: string,
    mcVersion?: string
): Promise<PluginArtifact> {
    if (!/^[A-Za-z0-9_-]{3,64}$/.test(projectId)) {
        throw new Error('Invalid Modrinth project id');
    }
    const params = new URLSearchParams();
    if (loader) params.set('loaders', JSON.stringify([loader]));
    if (mcVersion && /^\d+\.\d+(\.\d+)?$/.test(mcVersion)) {
        params.set('game_versions', JSON.stringify([mcVersion]));
    }
    let versions = await fetchJson<
        Array<{
            id: string;
            version_number: string;
            loaders: string[];
            game_versions: string[];
            files: Array<{
                url: string;
                filename: string;
                primary: boolean;
                size: number;
                hashes: { sha512?: string; sha1?: string };
            }>;
        }>
    >(`https://api.modrinth.com/v2/project/${projectId}/version?${params.toString()}`);

    // Fall back to any Bukkit-family build if the strict filter returns nothing.
    if (!versions.length) {
        const all = await fetchJson<typeof versions>(`https://api.modrinth.com/v2/project/${projectId}/version`);
        versions = all.filter((v) => v.loaders.some((l) => ['bukkit', 'spigot', 'paper', 'purpur', 'folia'].includes(l)));
        if (!versions.length) {
            throw new Error('This project has no Bukkit, Spigot or Paper build. It is probably a mod, datapack or resource pack.');
        }
    }

    const version = versions[0];
    const file = version.files.find((f) => f.primary) || version.files[0];
    if (!file) throw new Error('This version has no downloadable file');

    return {
        fileName: file.filename,
        downloadUrl: file.url,
        hash: file.hashes?.sha512 ? { algorithm: 'sha512', digest: file.hashes.sha512 } : undefined,
        sizeBytes: file.size,
        versionLabel: version.version_number,
    };
}

/* ------------------------------------------------------------------- SpigotMC */

/**
 * SpigotMC has no official public API. Spiget is a community mirror used here
 * only to search and download published resources. The UI marks it as such.
 */
export async function searchSpigot(opts: {
    query: string;
    page: number;
    pageSize: number;
}): Promise<PluginSearchResult> {
    const query = opts.query.trim();
    const url = query
        ? `https://api.spiget.org/v2/search/resources/${encodeURIComponent(query)}?field=name&size=${opts.pageSize}&page=${opts.page}`
        : `https://api.spiget.org/v2/resources/free?size=${opts.pageSize}&page=${opts.page}&sort=-downloads`;
    const data = await fetchJson<
        Array<{
            id: number;
            name: string;
            tag?: string;
            author?: { id: number };
            version?: { id: number };
            icon?: { url: string };
            downloads?: number;
            testedVersions?: string[];
        }>
    >(url, { Accept: 'application/json' });

    return {
        hits: (data || [])
            .filter((r) => r && r.id && r.name)
            .map((r) => ({
                source: 'spigot' as const,
                id: String(r.id),
                title: r.name,
                description: r.tag || 'SpigotMC resource',
                author: r.author ? `Author #${r.author.id}` : 'Unknown author',
                iconUrl: r.icon?.url ? `https://www.spigotmc.org/${String(r.icon.url).replace(/^\//, '')}` : null,
                downloads: r.downloads || 0,
                categories: (r.testedVersions || []).slice(0, 4),
                url: `https://www.spigotmc.org/resources/${r.id}/`,
            })),
        total: (data || []).length + (opts.page - 1) * opts.pageSize,
        page: opts.page,
        pageSize: opts.pageSize,
        notice: 'SpigotMC search uses the community Spiget index. Downloads come from SpigotMC.',
    };
}

export async function resolveSpigotArtifact(resourceId: string): Promise<PluginArtifact> {
    if (!/^\d{1,10}$/.test(resourceId)) {
        throw new Error('Invalid SpigotMC resource id');
    }
    const resource = await fetchJson<{
        id: number;
        name: string;
        file?: { type?: string; size?: number; sizeUnit?: string; url?: string };
        version?: { id: number };
    }>(`https://api.spiget.org/v2/resources/${resourceId}`, { Accept: 'application/json' });

    const safeName = resource.name.replace(/[^A-Za-z0-9._ -]/g, '').replace(/\s+/g, '-').trim() || `spigot-${resourceId}`;
    return {
        fileName: `${safeName}.jar`,
        downloadUrl: `https://api.spiget.org/v2/resources/${resourceId}/download`,
        versionLabel: resource.version?.id ? `v${resource.version.id}` : undefined,
    };
}

/* ---------------------------------------------------------------- CurseForge */

const CURSEFORGE_CLASS_BUKKIT = 5;
const CURSEFORGE_GAME_MINECRAFT = 432;

export async function searchCurseForge(
    apiKey: string,
    opts: { query: string; page: number; pageSize: number; mcVersion?: string }
): Promise<PluginSearchResult> {
    if (!apiKey) {
        throw new Error('CurseForge needs an API key. Add it in Admin, Settings, Plugin sources.');
    }
    const params = new URLSearchParams({
        gameId: String(CURSEFORGE_GAME_MINECRAFT),
        classId: String(CURSEFORGE_CLASS_BUKKIT),
        searchFilter: opts.query,
        sortField: '6',
        sortOrder: 'desc',
        index: String((opts.page - 1) * opts.pageSize),
        pageSize: String(opts.pageSize),
    });
    if (opts.mcVersion && /^\d+\.\d+(\.\d+)?$/.test(opts.mcVersion)) {
        params.set('gameVersion', opts.mcVersion);
    }
    const data = await fetchJson<{
        data: Array<{
            id: number;
            name: string;
            summary: string;
            logo?: { thumbnailUrl?: string };
            authors?: Array<{ name: string }>;
            downloadCount?: number;
            links?: { websiteUrl?: string };
        }>;
    }>(`https://api.curseforge.com/v1/mods/search?${params}`, { 'x-api-key': apiKey });

    return {
        hits: (data.data || []).map((mod) => ({
            source: 'curseforge' as const,
            id: String(mod.id),
            title: mod.name,
            description: mod.summary,
            author: mod.authors?.[0]?.name || 'Unknown author',
            iconUrl: mod.logo?.thumbnailUrl || null,
            downloads: mod.downloadCount || 0,
            categories: ['Bukkit plugin'],
            url: mod.links?.websiteUrl || `https://www.curseforge.com/minecraft/bukkit-plugins`,
        })),
        total: (data.data || []).length + (opts.page - 1) * opts.pageSize,
        page: opts.page,
        pageSize: opts.pageSize,
    };
}

export async function resolveCurseForgeArtifact(
    apiKey: string,
    modId: string,
    mcVersion?: string
): Promise<PluginArtifact> {
    if (!apiKey) throw new Error('CurseForge API key is not configured.');
    if (!/^\d{1,12}$/.test(modId)) throw new Error('Invalid CurseForge project id');

    const params = new URLSearchParams({ pageSize: '50' });
    if (mcVersion && /^\d+\.\d+(\.\d+)?$/.test(mcVersion)) params.set('gameVersion', mcVersion);

    const data = await fetchJson<{
        data: Array<{
            id: number;
            fileName: string;
            downloadUrl: string | null;
            hashes?: Array<{ algo: number; value: string }>;
        }>;
    }>(`https://api.curseforge.com/v1/mods/${modId}/files?${params}`, { 'x-api-key': apiKey });

    const files = (data.data || []).filter((f) => /\.jar$/i.test(f.fileName));
    if (!files.length) throw new Error('No plugin JAR is available for this Minecraft version');

    const file = files[0];
    let downloadUrl = file.downloadUrl || '';
    if (!downloadUrl) {
        // CurseForge CDN path is derived from the file id.
        const first = Math.floor(file.id / 1000);
        const rest = file.id % 1000;
        downloadUrl = `https://edge.forgecdn.net/files/${first}/${rest}/${encodeURIComponent(file.fileName)}`;
    }
    if (!/^https:\/\/(edge\.forgecdn\.net|mediafilez\.forgecdn\.net|www\.curseforge\.com)\//.test(downloadUrl)) {
        throw new Error('CurseForge returned an unexpected download host');
    }

    const sha1 = file.hashes?.find((h) => h.algo === 1)?.value;
    return {
        fileName: file.fileName,
        downloadUrl,
        hash: sha1 ? { algorithm: 'sha1', digest: sha1 } : undefined,
    };
}

/* ---------------------------------------------------------------- downloader */

const MAX_PLUGIN_BYTES = 80 * 1024 * 1024;

export async function downloadArtifact(
    artifact: PluginArtifact,
    allowedHostPattern: RegExp
): Promise<{ buffer: Buffer; sha1: string; sha512: string }> {
    let url: URL;
    try {
        url = new URL(artifact.downloadUrl);
    } catch {
        throw new Error('Invalid download URL');
    }
    if (url.protocol !== 'https:' || !allowedHostPattern.test(url.hostname)) {
        throw new Error(`Blocked download host: ${url.hostname}`);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
        const res = await fetch(url, {
            headers: { 'User-Agent': USER_AGENT },
            signal: controller.signal,
            redirect: 'follow',
        });
        if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);

        const length = Number(res.headers.get('content-length') || 0);
        if (length && length > MAX_PLUGIN_BYTES) {
            throw new Error('Download is larger than the 80 MB plugin limit');
        }
        const buffer = Buffer.from(await res.arrayBuffer());
        if (buffer.length > MAX_PLUGIN_BYTES) {
            throw new Error('Download is larger than the 80 MB plugin limit');
        }

        if (artifact.hash?.digest) {
            const actual = crypto.createHash(artifact.hash.algorithm).update(buffer).digest('hex').toLowerCase();
            if (actual !== artifact.hash.digest.toLowerCase()) {
                throw new Error(`Checksum mismatch (${artifact.hash.algorithm}). The file was rejected.`);
            }
        }
        if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
            throw new Error('The downloaded file is not a JAR archive');
        }

        return {
            buffer,
            sha1: crypto.createHash('sha1').update(buffer).digest('hex'),
            sha512: crypto.createHash('sha512').update(buffer).digest('hex'),
        };
    } finally {
        clearTimeout(timer);
    }
}
