# Miracle Cloud — theme, plugin manager and installation guide

Miracle Cloud is a visual layer and a set of extra features on top of this
ptero-js panel. The panel is still a Node.js + Express + React-bundle panel.
No new database is introduced and no existing table is changed.

## 1. What it adds

| Feature | Where | Notes |
|---|---|---|
| Dark glass theme for the client panel | `frontend/public/themes/miracle/miracle.css` | Restyles the prebuilt Pterodactyl React bundle. The bundle itself is not rebuilt. |
| Admin panel theme | `frontend/public/themes/miracle/admin.css` | Restyles AdminLTE pages. |
| Branding + theme settings | Admin → Appearance (`/admin/appearance`) | Stored in the existing `settings` table. Applies to all users and devices. |
| Login customisation | Same page, "Login page" section | Heading, subtitle, banner, background image, logo, favicon. |
| Minecraft plugin manager | Server → Plugins (`/server/<id>/plugins`) | Modrinth, SpigotMC (Spiget index) and CurseForge (API key needed), plus JAR upload. |
| Theme installer | `bash install.sh theme` | Copies the theme into an existing panel and patches the integration points. |

## 2. Install the theme into an existing panel

```bash
# finds the panel by itself, then installs the theme
bash install.sh theme

# optional: give the folder yourself
bash install.sh theme /opt/ptero-js
bash scripts/install-theme.sh --dir /opt/ptero-js
bash scripts/install-theme.sh --skip-check --no-restart
```

How the installer finds the panel, in this order:

1. the folder given with `--dir`, or `APP_DIR`, or the current folder;
2. the working folder of a running panel process (`node ... server.ts`);
3. common places: `/root/ptero-js`, `/opt/ptero-js`, `/var/www/ptero-js`,
   `/srv/ptero-js`, `~/ptero-js`, `/home/*/ptero-js`;
4. a short search (depth 3) under `/root`, `/opt`, `/srv`, `/var/www`, `/home`,
   `/workspace`.

A folder counts as a panel when it has `server.ts`, `package.json` and
`backend/src/api/`. If the installer finds more than one panel it shows a list.
On a terminal you choose the folder by number. Without a terminal it uses the
first one and prints the others.

The installer does four things:

1. Copies the theme, appearance module, plugin module and pages into the panel.
2. Patches `server.ts`, `spaRouter.ts`, `adminRouter.ts`, `wrapper.ejs`,
   `admin/partials/header.ejs`, `admin/partials/footer.ejs` and
   `admin/settings.ejs`. Each edit is idempotent, so running it again is safe.
3. Runs `tsc --noEmit` when TypeScript is installed.
4. Restarts the PM2 process `ptero-js`, when PM2 is present.

Every file that the installer changes is copied to
`<panel>/.theme-backup/<timestamp>/` before it is touched.

The panel caches EJS views when `NODE_ENV=production`. Always restart the panel
after an update, or you will still see the old pages.

### Rollback

```bash
# restore the files from the newest backup
cd /opt/ptero-js
cp -a .theme-backup/<timestamp>/. .
pm2 restart ptero-js
```

The theme writes only to `settings` rows, so removing it does not affect users,
servers, files or backups.

## 3. Appearance settings

Stored as JSON rows with these keys:

- `settings:appearance:branding`
- `settings:appearance:theme`
- `settings:appearance:login`
- `settings:appearance:previous` (one-step restore)
- `settings:appearance:updated_at`, `settings:appearance:updated_by`

The generated stylesheet is served at `/themes/miracle/theme.css`. Public
branding data is served at `/api/theme/branding`.

Uploaded images go to `storage/branding/` with random names. Only PNG, JPEG and
WebP are accepted (max 2 MB). SVG upload is rejected on purpose. Every change is
written to the `activity_logs` table.

## 4. Minecraft plugin manager

### Supported sources

| Source | Search | Install | Requirement |
|---|---|---|---|
| Modrinth | Official API v2 | Official API + SHA-512 check | None |
| SpigotMC | Spiget community index | SpigotMC download endpoint | None |
| CurseForge | Official API | Official API + SHA-1 check when present | API key in Admin → Settings |
| Manual JAR | — | File upload | `file.update` permission |

CurseForge key: add it at `/admin/settings` (field "CurseForge API Key"). It is
stored in the `settings` table and never sent to the browser.

### Behaviour

- Only servers whose egg software is `paper`, `purpur`, `spigot` or `folia` can
  install plugins. Other servers see an explanation instead of install buttons.
- The target folder is `storage/servers/<uuid>/plugins/`. Paths are resolved
  through `backend/src/files/pathSafety.ts`, so a file can never leave the
  server folder.
- The server must be stopped. The panel does not restart a server on its own.
- Files are checked for the JAR (ZIP) signature and a 80 MB size limit.
  Downloads must come from the source's own host.
- Installed files are recorded in `storage/servers/<uuid>/.miracle/plugins.json`.
  Files added with the file manager still appear in the list, without project
  details.
- Installing the same project again replaces the existing JAR instead of adding
  a duplicate.
- Every install, upload and removal is written to the activity log.

### API endpoints

```
GET    /api/client/servers/:server/plugins/installed
GET    /api/client/servers/:server/plugins/search?source=&q=&page=
POST   /api/client/servers/:server/plugins/install     {source, projectId, title}
POST   /api/client/servers/:server/plugins/upload      multipart field "file"
DELETE /api/client/servers/:server/plugins/:file
```

All of them require a session or API key, server access, and `file.read` /
`file.update` permissions. Search is limited to 40 requests per minute, plugin
actions to 10 per minute.

## 5. Known limits

- Client pages use the prebuilt Pterodactyl bundle, so the layout cannot change.
  The theme changes colours, surfaces, typography and branding only.
- The Plugins page is server-rendered (EJS) and is linked from the server top
  bar. It is not a tab inside the React bundle.
- SpigotMC has no official API. Search results come from the community Spiget
  index; downloads come from SpigotMC. The source is labelled in the interface.
- A plugin install is blocked while the server is running. There is no queued
  install/restart workflow yet.
