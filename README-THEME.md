# Miracle Cloud theme package

This folder installs the Miracle Cloud theme, the admin appearance manager and the
Minecraft plugin manager into an existing ptero-js panel.

## Install

```bash
tar -xzf miracle-cloud-theme.tar.gz
cd miracle-cloud-theme
bash install.sh
```

The installer finds the panel by itself. It looks at running panel processes,
then /root/ptero-js, /opt/ptero-js, /var/www/ptero-js, /srv/ptero-js, ~/ptero-js
and /home/*/ptero-js. Give a folder if you want to be sure:

```bash
bash install.sh /root/ptero-js
```

Options: `--skip-check` (no TypeScript check), `--no-restart` (no PM2 restart).

## After install

1. Open `/admin/appearance` and set name, logo, favicon and background.
2. Open a Paper or Spigot server and use the "Plugins" entry in its top bar.
3. Add a CurseForge API key in `/admin/settings` if you want that source.

## Rollback

```bash
cd /root/ptero-js
cp -a .theme-backup/<timestamp>/. .
pm2 restart ptero-js
```

Full notes: docs/MIRACLE-CLOUD.md
