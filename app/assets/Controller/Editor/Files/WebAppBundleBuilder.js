/**
 * Appends a zero-code, 100% offline-capable Standalone Web-App & PWA shell
 * (`index.html`, `manifest.webmanifest`, `sw.js`, PNG/SVG app icons, bundled player runtime chunks,
 * and optional offline PBR terrain assets) into an exported ThreeStage ZIP archive.
 * The resulting ZIP runs directly on static hosting, as an iOS/Android Offline-PWA, or as 1:1 input
 * for the Capacitor native `.apk` / `.ipa` build pipeline under `native/`.
 */
export class WebAppBundleBuilder {

    /**
     * Escapes text safely for insertion into HTML attributes or element bodies.
     * @param {string} value Raw text.
     * @returns {string}
     */
    escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    /**
     * Generates a crisp PNG app icon Blob on an offscreen canvas for Android/iOS PWA & splash screens.
     * @param {number} size Square icon dimension in pixels (192 or 512).
     * @param {string} title App display title (first letter used as subtle monogram accent).
     * @returns {Promise<Blob | null>}
     */
    async createPngIcon(size, title) {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            return null;
        }

        // Deep cosmic space background with luminous cyan-gold nebula glow
        const bg = ctx.createRadialGradient(size * 0.32, size * 0.3, size * 0.05, size * 0.5, size * 0.5, size * 0.72);
        bg.addColorStop(0.0, '#1e5b99');
        bg.addColorStop(0.45, '#0b1c38');
        bg.addColorStop(1.0, '#04070f');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, size, size);

        // Glowing orbital ring emblem
        ctx.save();
        ctx.translate(size * 0.5, size * 0.5);
        ctx.rotate(-0.32);
        ctx.strokeStyle = 'rgba(126, 227, 255, 0.82)';
        ctx.lineWidth = Math.max(4, size * 0.032);
        ctx.beginPath();
        ctx.ellipse(0, 0, size * 0.35, size * 0.14, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Central glowing planet/star sphere
        const sphere = ctx.createRadialGradient(
            size * 0.43,
            size * 0.42,
            size * 0.03,
            size * 0.5,
            size * 0.5,
            size * 0.22
        );
        sphere.addColorStop(0.0, '#fff4cc');
        sphere.addColorStop(0.35, '#7ee3ff');
        sphere.addColorStop(0.82, '#1d69b8');
        sphere.addColorStop(1.0, '#0a234a');
        ctx.fillStyle = sphere;
        ctx.beginPath();
        ctx.arc(size * 0.5, size * 0.5, size * 0.21, 0, Math.PI * 2);
        ctx.fill();

        // Subtle crisp initial badge
        const initial = (String(title || '3').trim()[0] || '3').toUpperCase();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.font = `700 ${Math.round(size * 0.14)}px system-ui, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(initial, size * 0.5, size * 0.84);

        return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
    }

    /**
     * Generates a scalable SVG favicon & maskable app icon.
     * @returns {string}
     */
    createSvgIcon() {
        return [
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">',
            '  <defs>',
            '    <radialGradient id="bg" cx="35%" cy="30%" r="75%">',
            '      <stop offset="0%" stop-color="#1e5b99"/>',
            '      <stop offset="50%" stop-color="#0b1c38"/>',
            '      <stop offset="100%" stop-color="#04070f"/>',
            '    </radialGradient>',
            '    <radialGradient id="orb" cx="38%" cy="35%" r="65%">',
            '      <stop offset="0%" stop-color="#fff4cc"/>',
            '      <stop offset="40%" stop-color="#7ee3ff"/>',
            '      <stop offset="100%" stop-color="#1557a0"/>',
            '    </radialGradient>',
            '  </defs>',
            '  <rect width="128" height="128" rx="26" fill="url(#bg)"/>',
            '  <ellipse cx="64" cy="64" rx="46" ry="18" transform="rotate(-18 64 64)" fill="none" stroke="#7ee3ff" stroke-width="4.5" stroke-opacity="0.85"/>',
            '  <circle cx="64" cy="64" r="24" fill="url(#orb)"/>',
            '</svg>',
            ''
        ].join('\n');
    }

    /**
     * Bundles the compiled standalone player runtime scripts, lazy dynamic import chunks,
     * optional offline PBR terrain assets, PWA icons, manifest, index.html, and offline service worker.
     * @param {object} options Bundle generation parameters.
     * @param {import('./ZipArchive.js').ZipArchive} options.zip Target ZIP archive already containing scene/model entries.
     * @param {string} options.appName Display name of the exported app/game.
     * @param {string} options.appId URL-safe project slug.
     * @param {boolean} [options.includePbrTerrain=false] Whether to include shared PBR terrain textures for offline use.
     * @param {AbortSignal} options.signal Cancellation signal.
     */
    async appendToZip({zip, appName, appId, includePbrTerrain = false, signal}) {
        const [entrypointsRes, manifestRes] = await Promise.all([
            fetch('/build/entrypoints.json', {signal}),
            fetch('/build/manifest.json', {signal})
        ]);
        if (!entrypointsRes.ok || !manifestRes.ok) {
            throw new Error('Runtime-Player-Build-Manifeste (/build/entrypoints.json) konnten nicht geladen werden.');
        }

        const entrypoints = await entrypointsRes.json();
        const manifest = await manifestRes.json();
        const playerScripts = entrypoints?.entrypoints?.player?.js ?? [];
        if (playerScripts.length === 0) {
            throw new Error('Der Runtime-Player-Entry ("player") fehlt im aktuellen Build.');
        }

        // Collect entry scripts + all lazy numeric JS chunks (procedural models, terrain, etc.)
        const excludedEntries = new Set([
            manifest['build/app.js'],
            manifest['build/bootstrap-framework.js'],
            manifest['build/css-theme-default.js']
        ]);
        const jsUrls = new Set(playerScripts);
        for (const [key, url] of Object.entries(manifest)) {
            if (!key.endsWith('.js') || typeof url !== 'string' || excludedEntries.has(url)) {
                continue;
            }
            if (/^build\/\d+\..+\.js$/.test(key)) {
                jsUrls.add(url);
            }
        }

        const bundledEntryScripts = [];
        for (const rawUrl of jsUrls) {
            signal.throwIfAborted();
            const response = await fetch(rawUrl, {signal});
            if (!response.ok) {
                continue;
            }
            const zipPath = rawUrl.replace(/^\/+/, '');
            if (/^build\/runtime\.[^/]+\.js$/.test(zipPath)) {
                // Rewrite webpack publicPath so lazy chunks resolve cleanly at domain root AND in subpaths / Capacitor.
                const source = await response.text();
                const patched = source.replace(/\.p="\/build\/"/g, '.p=new URL("./build/",document.baseURI).href');
                zip.addText(zipPath, patched);
            } else {
                await zip.addBinary(zipPath, await response.arrayBuffer());
            }
            if (playerScripts.includes(rawUrl)) {
                bundledEntryScripts.push(`./${zipPath}`);
            }
        }

        // Ensure exact script execution order matching entrypoints.json
        const orderedScripts = playerScripts
            .map((rawUrl) => `./${rawUrl.replace(/^\/+/, '')}`)
            .filter((path) => bundledEntryScripts.includes(path));

        // Bundle shared PBR terrain presets & textures when any exported scene uses PBR terrain
        if (includePbrTerrain) {
            for (const [key, url] of Object.entries(manifest)) {
                if (typeof url !== 'string') {
                    continue;
                }
                if (key.startsWith('build/images/trail/pbr/') || key.startsWith('build/materials/terrain/')) {
                    signal.throwIfAborted();
                    const res = await fetch(url, {signal});
                    if (res.ok) {
                        await zip.addBinary(url.replace(/^\/+/, ''), await res.arrayBuffer());
                    }
                }
            }
        }

        // PWA Icons (SVG + 192px & 512px PNG)
        zip.addText('icons/icon.svg', this.createSvgIcon());
        const [icon192, icon512] = await Promise.all([
            this.createPngIcon(192, appName),
            this.createPngIcon(512, appName)
        ]);
        if (icon192) {
            await zip.addBinary('icons/icon-192.png', icon192);
        }
        if (icon512) {
            await zip.addBinary('icons/icon-512.png', icon512);
        }

        // Web App Manifest (installable Offline-PWA on Android & iOS)
        const safeName = String(appName || 'ThreeStage App').trim() || 'ThreeStage App';
        const shortName = safeName.slice(0, 18);
        zip.addJson('manifest.webmanifest', {
            name: safeName,
            short_name: shortName,
            start_url: './index.html',
            scope: './',
            display: 'standalone',
            orientation: 'any',
            background_color: '#04070f',
            theme_color: '#04070f',
            icons: [
                ...(icon192 ? [{src: './icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable'}] : []),
                ...(icon512 ? [{src: './icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable'}] : []),
                {src: './icons/icon.svg', sizes: 'any', type: 'image/svg+xml'}
            ]
        });

        // Standalone index.html with full-viewport safe-area layout, multi-scene HUD & offline SW registration
        zip.addText('index.html', this.buildIndexHtml(safeName, orderedScripts));

        // Offline Service Worker pre-caching every single file in this ZIP for airplane-mode usage
        const cachePaths = ['./', ...zip.entries.map((entry) => `./${entry.path}`)];
        zip.addText('sw.js', this.buildServiceWorker(appId, cachePaths));
    }

    /**
     * Generates the standalone zero-code `index.html` hosting ThreeStagePlayer as a clean,
     * chrome-free fullscreen game/app canvas (without debug badges or editor/scene dropdowns).
     * @param {string} appName Escaped page title.
     * @param {string[]} scripts Relative script URLs in execution order.
     * @returns {string}
     */
    buildIndexHtml(appName, scripts) {
        const title = this.escapeHtml(appName);
        const scriptTags = scripts.map((src) => `    <script defer src="${this.escapeHtml(src)}"></script>`).join('\n');
        return `<!DOCTYPE html>
<html lang="de">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
    <meta name="theme-color" content="#04070f" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="${title}" />
    <title>${title}</title>
    <link rel="manifest" href="./manifest.webmanifest" />
    <link rel="icon" href="./icons/icon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="./icons/icon-192.png" />
    <style>
        *, *::before, *::after { box-sizing: border-box; }
        html, body {
            margin: 0;
            padding: 0;
            width: 100%;
            height: 100%;
            overflow: hidden;
            background: #04070f;
            color: #eef4fb;
            font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
            -webkit-user-select: none;
            user-select: none;
            overscroll-behavior: none;
        }
        .app-shell {
            position: relative;
            width: 100vw;
            height: 100dvh;
            overflow: hidden;
        }
        .app-stage {
            width: 100%;
            height: 100%;
        }
        .app-toast {
            position: absolute;
            left: 50%;
            bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
            transform: translateX(-50%);
            z-index: 20;
            padding: 0.48rem 0.95rem;
            border-radius: 8px;
            background: rgba(8, 13, 24, 0.88);
            border: 1px solid rgba(142, 216, 245, 0.35);
            color: #eef4fb;
            font-size: 0.84rem;
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
        }
    </style>
${scriptTags}
</head>
<body>
    <main class="app-shell" id="app-shell">
        <div class="app-stage" id="app-stage" aria-label="${title}"></div>
        <div class="app-toast" id="app-toast" role="status" aria-live="polite" hidden></div>
    </main>
    <script>
        window.addEventListener('DOMContentLoaded', () => {
            const shell = document.getElementById('app-shell');
            const stage = document.getElementById('app-stage');
            const toast = document.getElementById('app-toast');
            let toastTimer = null;

            const showToast = (msg) => {
                toast.textContent = msg;
                toast.hidden = false;
                clearTimeout(toastTimer);
                toastTimer = setTimeout(() => { toast.hidden = true; }, 3200);
            };

            const player = new window.ThreeStage.ThreeStagePlayer(stage, {
                src: './project.json',
                controls: {damping: true},
                interactive: true,
                idleFps: 30
            });
            window.threeStagePlayer = player;

            const syncBackdrop = () => {
                const live = player.scene;
                if (!live) return;
                if (live.scene?.background === null && live.scene?.fog?.color) {
                    shell.style.background = '#' + live.scene.fog.color.getHexString();
                } else {
                    shell.style.background = live.terrainType === 'none' ? '#04070f' : '#1b212c';
                }
            };

            stage.addEventListener('threestage:ready', syncBackdrop);
            stage.addEventListener('threestage:scenechange', syncBackdrop);
            stage.addEventListener('threestage:error', (e) => {
                showToast(e.detail?.message || 'Szene konnte nicht geladen werden.');
            });

            if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
                navigator.serviceWorker.register('./sw.js').catch(() => {});
            }
        });
    </script>
</body>
</html>
`;
    }

    /**
     * Generates a cache-first offline Service Worker pre-caching every asset in the exported ZIP.
     * @param {string} appId Project slug used to namespace the cache key.
     * @param {string[]} urls Relative URLs to pre-cache on install.
     * @returns {string}
     */
    buildServiceWorker(appId, urls) {
        const slug = String(appId || 'threestage').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
        const cacheName = `threestage-${slug}-v1`;
        const uniqueUrls = [...new Set(urls)];
        return `const CACHE_NAME = ${JSON.stringify(cacheName)};
const ASSETS = ${JSON.stringify(uniqueUrls, null, 2)};

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(ASSETS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') {
        return;
    }
    event.respondWith(
        caches.match(event.request).then((cached) => cached || fetch(event.request))
    );
});
`;
    }

}
