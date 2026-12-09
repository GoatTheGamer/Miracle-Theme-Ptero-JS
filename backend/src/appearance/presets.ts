/**
 * Miracle Cloud appearance model.
 *
 * All values are plain data stored as JSON rows in the existing `settings` table
 * (keys `settings:appearance:branding|theme|login`). Nothing here touches the
 * database schema, so appearance can be reset without a migration.
 */

export interface BrandingSettings {
    panelName: string;
    tagline: string;
    logoUrl: string;
    logoMarkUrl: string;
    faviconUrl: string;
    footerText: string;
    supportUrl: string;
    docsUrl: string;
    communityUrl: string;
    contactEmail: string;
    loginBackgroundUrl: string;
    dashboardBackgroundUrl: string;
}

export interface ThemeSettings {
    preset: string;
    primary: string;
    secondary: string;
    accent: string;
    background: string;
    surface: string;
    sidebar: string;
    radius: number;
    font: string;
    glow: number;
    motion: 'full' | 'subtle' | 'off';
    effects: boolean;
    allowLightMode: boolean;
}

export interface LoginSettings {
    heading: string;
    subtitle: string;
    announcement: string;
    announceEnabled: boolean;
    backgroundUrl: string;
}

export interface AppearanceSettings {
    branding: BrandingSettings;
    theme: ThemeSettings;
    login: LoginSettings;
    updatedAt: string | null;
    updatedBy: string | null;
}

export const PRESET_LABELS: Record<string, string> = {
    'miracle-dark': 'Miracle Dark',
    'nebula-glass': 'Nebula Glass',
    'midnight-violet': 'Midnight Violet',
    'crimson-night': 'Crimson Night',
    'ocean-cyan': 'Ocean Cyan',
    emerald: 'Emerald',
    'minimal-dark': 'Minimal Dark',
    custom: 'Custom',
};

type PresetTheme = Pick<
    ThemeSettings,
    'primary' | 'secondary' | 'accent' | 'background' | 'surface' | 'sidebar' | 'glow' | 'radius'
>;

export const PRESETS: Record<string, PresetTheme> = {
    'miracle-dark': {
        primary: '#7c5cff',
        secondary: '#1b1440',
        accent: '#38e1ff',
        background: '#07070f',
        surface: '#12121f',
        sidebar: '#0a0a16',
        glow: 45,
        radius: 14,
    },
    'nebula-glass': {
        primary: '#8b5cf6',
        secondary: '#221a52',
        accent: '#22d3ee',
        background: '#080711',
        surface: '#151327',
        sidebar: '#0b0a19',
        glow: 60,
        radius: 18,
    },
    'midnight-violet': {
        primary: '#a855f7',
        secondary: '#2a1a5e',
        accent: '#c084fc',
        background: '#0a0716',
        surface: '#171029',
        sidebar: '#0d091b',
        glow: 40,
        radius: 12,
    },
    'crimson-night': {
        primary: '#f43f5e',
        secondary: '#3b0d1c',
        accent: '#fb7185',
        background: '#0d060a',
        surface: '#1b0c12',
        sidebar: '#12070c',
        glow: 35,
        radius: 12,
    },
    'ocean-cyan': {
        primary: '#0ea5e9',
        secondary: '#0b2a3d',
        accent: '#22d3ee',
        background: '#050a12',
        surface: '#0c1622',
        sidebar: '#070e18',
        glow: 40,
        radius: 12,
    },
    emerald: {
        primary: '#10b981',
        secondary: '#0b2f26',
        accent: '#34d399',
        background: '#050c0a',
        surface: '#0b1714',
        sidebar: '#070f0d',
        glow: 35,
        radius: 12,
    },
    'minimal-dark': {
        primary: '#e2e8f0',
        secondary: '#1f2937',
        accent: '#94a3b8',
        background: '#0b0d10',
        surface: '#14171c',
        sidebar: '#0e1014',
        glow: 0,
        radius: 8,
    },
    custom: {
        primary: '#7c5cff',
        secondary: '#1b1440',
        accent: '#38e1ff',
        background: '#07070f',
        surface: '#12121f',
        sidebar: '#0a0a16',
        glow: 45,
        radius: 14,
    },
};

export const DEFAULT_APPEARANCE: AppearanceSettings = {
    branding: {
        panelName: 'Miracle Cloud',
        tagline: 'Premium game and application hosting',
        logoUrl: '/themes/miracle/logo.svg',
        logoMarkUrl: '/themes/miracle/mark.svg',
        faviconUrl: '/themes/miracle/favicon.svg',
        footerText: 'Miracle Cloud',
        supportUrl: '',
        docsUrl: '',
        communityUrl: '',
        contactEmail: '',
        loginBackgroundUrl: '',
        dashboardBackgroundUrl: '',
    },
    theme: {
        preset: 'miracle-dark',
        ...PRESETS['miracle-dark'],
        font: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif",
        motion: 'full',
        effects: true,
        allowLightMode: false,
    },
    login: {
        heading: 'Welcome to Miracle Cloud',
        subtitle: 'Sign in to manage your servers, files and backups.',
        announcement: '',
        announceEnabled: false,
        backgroundUrl: '',
    },
    updatedAt: null,
    updatedBy: null,
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(value: unknown): value is string {
    return typeof value === 'string' && HEX.test(value);
}

/** Accepts only same-site absolute paths or http(s) URLs. Blocks javascript: and data: URIs. */
export function sanitizeAssetUrl(value: unknown, fallback = ''): string {
    const raw = String(value ?? '').trim();
    if (!raw) return fallback;
    if (raw.startsWith('/') && !raw.startsWith('//')) return raw.slice(0, 400);
    if (/^https?:\/\//i.test(raw)) return raw.slice(0, 400);
    return fallback;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
}

function safeText(value: unknown, fallback: string, max = 120): string {
    const raw = String(value ?? '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .trim();
    if (!raw) return fallback;
    return raw.slice(0, max);
}

/** Merges user input into a validated appearance object. Never throws. */
export function sanitizeAppearance(input: unknown, base: AppearanceSettings = DEFAULT_APPEARANCE): AppearanceSettings {
    const raw = (input && typeof input === 'object' ? input : {}) as Record<string, any>;
    const brandingIn = (raw.branding && typeof raw.branding === 'object' ? raw.branding : {}) as Record<string, any>;
    const themeIn = (raw.theme && typeof raw.theme === 'object' ? raw.theme : {}) as Record<string, any>;
    const loginIn = (raw.login && typeof raw.login === 'object' ? raw.login : {}) as Record<string, any>;

    const presetName = String(themeIn.preset ?? base.theme.preset);
    const preset = PRESETS[presetName] ? presetName : base.theme.preset;
    const presetDefaults = PRESETS[preset];

    const theme: ThemeSettings = {
        preset,
        primary: isHexColor(themeIn.primary) ? themeIn.primary : presetDefaults.primary,
        secondary: isHexColor(themeIn.secondary) ? themeIn.secondary : presetDefaults.secondary,
        accent: isHexColor(themeIn.accent) ? themeIn.accent : presetDefaults.accent,
        background: isHexColor(themeIn.background) ? themeIn.background : presetDefaults.background,
        surface: isHexColor(themeIn.surface) ? themeIn.surface : presetDefaults.surface,
        sidebar: isHexColor(themeIn.sidebar) ? themeIn.sidebar : presetDefaults.sidebar,
        radius: clampNumber(themeIn.radius, 0, 28, presetDefaults.radius),
        font: safeText(themeIn.font, base.theme.font, 160),
        glow: clampNumber(themeIn.glow, 0, 100, presetDefaults.glow),
        motion: ['full', 'subtle', 'off'].includes(String(themeIn.motion)) ? (themeIn.motion as ThemeSettings['motion']) : base.theme.motion,
        effects: themeIn.effects === undefined ? base.theme.effects : Boolean(themeIn.effects),
        allowLightMode: themeIn.allowLightMode === undefined ? base.theme.allowLightMode : Boolean(themeIn.allowLightMode),
    };

    const branding: BrandingSettings = {
        panelName: safeText(brandingIn.panelName, base.branding.panelName, 60),
        tagline: safeText(brandingIn.tagline, base.branding.tagline, 120),
        logoUrl: sanitizeAssetUrl(brandingIn.logoUrl, base.branding.logoUrl),
        logoMarkUrl: sanitizeAssetUrl(brandingIn.logoMarkUrl, base.branding.logoMarkUrl),
        faviconUrl: sanitizeAssetUrl(brandingIn.faviconUrl, base.branding.faviconUrl),
        footerText: safeText(brandingIn.footerText, base.branding.footerText, 160),
        supportUrl: sanitizeAssetUrl(brandingIn.supportUrl, base.branding.supportUrl),
        docsUrl: sanitizeAssetUrl(brandingIn.docsUrl, base.branding.docsUrl),
        communityUrl: sanitizeAssetUrl(brandingIn.communityUrl, base.branding.communityUrl),
        contactEmail: safeText(brandingIn.contactEmail, base.branding.contactEmail, 160),
        loginBackgroundUrl: sanitizeAssetUrl(brandingIn.loginBackgroundUrl, base.branding.loginBackgroundUrl),
        dashboardBackgroundUrl: sanitizeAssetUrl(brandingIn.dashboardBackgroundUrl, base.branding.dashboardBackgroundUrl),
    };

    const login: LoginSettings = {
        heading: safeText(loginIn.heading, base.login.heading, 90),
        subtitle: safeText(loginIn.subtitle, base.login.subtitle, 180),
        announcement: safeText(loginIn.announcement, base.login.announcement, 300),
        announceEnabled: loginIn.announceEnabled === undefined ? base.login.announceEnabled : Boolean(loginIn.announceEnabled),
        backgroundUrl: sanitizeAssetUrl(loginIn.backgroundUrl, base.login.backgroundUrl),
    };

    return {
        branding,
        theme,
        login,
        updatedAt: base.updatedAt,
        updatedBy: base.updatedBy,
    };
}

/** CSS custom properties handed to the browser. Text values are escaped by the caller. */
export function appearanceCssVars(settings: AppearanceSettings): Record<string, string> {
    const t = settings.theme;
    return {
        '--mc-primary': t.primary,
        '--mc-secondary': t.secondary,
        '--mc-accent': t.accent,
        '--mc-bg': t.background,
        '--mc-surface': t.surface,
        '--mc-sidebar': t.sidebar,
        '--mc-radius': `${t.radius}px`,
        '--mc-font': t.font,
        '--mc-glow': String(t.glow / 100),
    };
}
