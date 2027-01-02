#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const APP_BUILD_DIR = path.join(REPO_ROOT, 'app', 'public', 'build');
const WWW_DIR = path.join(__dirname, 'www');
const DIST_DIR = path.join(__dirname, 'dist');
const ANDROID_DOCKER_IMAGE = 'threestage-android-builder:api35';

const TEMPLATE_DIRS = {
    space: 'Space',
    waldweg: 'Waldweg',
    empty: 'Empty'
};

/**
 * Parses CLI flags into a clean options object.
 * @param {string[]} argv Process CLI arguments.
 */
function parseArgs(argv) {
    const opts = {
        zip: null,
        template: null,
        name: 'ThreeStage App',
        id: 'de.threestage.app',
        platform: 'android',
        docker: false,
        localGradle: false,
        install: false
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--zip' && argv[i + 1]) {
            opts.zip = path.resolve(argv[++i]);
        } else if (arg === '--template' && argv[i + 1]) {
            opts.template = argv[++i].toLowerCase();
        } else if (arg === '--name' && argv[i + 1]) {
            opts.name = argv[++i];
        } else if (arg === '--id' && argv[i + 1]) {
            opts.id = argv[++i];
        } else if (arg === '--platform' && argv[i + 1]) {
            opts.platform = argv[++i].toLowerCase();
        } else if (arg === '--docker') {
            opts.docker = true;
        } else if (arg === '--local-gradle') {
            opts.localGradle = true;
        } else if (arg === '--install') {
            opts.install = true;
        } else if (arg === '--help' || arg === '-h') {
            printHelp();
            process.exit(0);
        }
    }
    return opts;
}

function printHelp() {
    console.log(`
ThreeStage Native App Builder (Capacitor Android .apk & iOS .ipa)

Verwendung:
  node native/build-app.mjs --zip <pfad/zum/webapp-pwa.zip> [Optionen]
  node native/build-app.mjs --template <space|waldweg|empty> [Optionen]

Optionen:
  --zip <datei>         Exportiertes "Als Web-App / Offline-PWA (ZIP)" aus dem ThreeStage-Editor
  --template <id>       Direkt-Build einer eingebauten Vorlage (space, waldweg, empty) ohne ZIP
  --name <titel>        App-Anzeigename (Standard: "ThreeStage App")
  --id <bundle-id>      Reverse-DNS App-ID (Standard: "de.threestage.app")
  --platform <ziel>     android | ios | all (Standard: android)
  --docker              Baut die Android-APK direkt im Docker-Container (kein Android Studio nötig)
  --local-gradle        Baut die Android-APK über ein lokal konfiguriertes ANDROID_HOME / Gradle
  --install             Installiert die erzeugte APK direkt per "adb install -r" auf ein verbundenes Smartphone
`);
}

function run(cmd, args, cwd = __dirname) {
    console.log(`\n$ ${cmd} ${args.join(' ')}`);
    execFileSync(cmd, args, {
        cwd,
        stdio: 'inherit',
        env: {
            ...process.env,
            CAPACITOR_TELEMETRY: 'off'
        }
    });
}

function copyDirRecursive(src, dest) {
    fs.mkdirSync(dest, {recursive: true});
    for (const entry of fs.readdirSync(src, {withFileTypes: true})) {
        const srcPath = path.join(src, entry.name);
        const destPath = path.join(dest, entry.name);
        if (entry.isDirectory()) {
            copyDirRecursive(srcPath, destPath);
        } else {
            fs.copyFileSync(srcPath, destPath);
        }
    }
}

/**
 * Unpacks an exported ThreeStage Web-App ZIP into native/www/ and verifies index.html + project.json exist.
 * @param {string} zipPath Path to ZIP archive.
 */
function prepareFromZip(zipPath) {
    if (!fs.existsSync(zipPath)) {
        throw new Error(`ZIP-Datei nicht gefunden: ${zipPath}`);
    }
    fs.rmSync(WWW_DIR, {recursive: true, force: true});
    fs.mkdirSync(WWW_DIR, {recursive: true});
    run('unzip', ['-q', '-o', zipPath, '-d', WWW_DIR], __dirname);

    if (!fs.existsSync(path.join(WWW_DIR, 'index.html'))) {
        throw new Error(
            'Das ZIP enthält keine index.html. Bitte im Editor "Datei -> Exportieren -> Als Web-App / Offline-PWA (ZIP)" wählen.'
        );
    }
}

/**
 * Builds a complete standalone offline bundle in native/www/ directly from app/public/build/ for a built-in template.
 * @param {string} templateId Built-in template key (space, waldweg, empty).
 * @param {string} appName App display name.
 */
function prepareFromTemplate(templateId, appName) {
    const folderName = TEMPLATE_DIRS[templateId];
    if (!folderName) {
        throw new Error(`Unbekannte Vorlage "${templateId}". Erlaubt: ${Object.keys(TEMPLATE_DIRS).join(', ')}`);
    }
    const entrypointsPath = path.join(APP_BUILD_DIR, 'entrypoints.json');
    const manifestPath = path.join(APP_BUILD_DIR, 'manifest.json');
    if (!fs.existsSync(entrypointsPath) || !fs.existsSync(manifestPath)) {
        throw new Error('Build-Dateien fehlen in app/public/build/. Bitte zuerst "cd app && npm run build" ausführen.');
    }

    const entrypoints = JSON.parse(fs.readFileSync(entrypointsPath, 'utf8'));
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const playerScripts = entrypoints?.entrypoints?.player?.js ?? [];
    if (playerScripts.length === 0) {
        throw new Error('Entrypoint "player" fehlt in app/public/build/entrypoints.json.');
    }

    fs.rmSync(WWW_DIR, {recursive: true, force: true});
    fs.mkdirSync(path.join(WWW_DIR, 'build'), {recursive: true});

    // 1. Copy template files as root project
    const templateSrcDir = path.join(APP_BUILD_DIR, 'editor-templates', folderName);
    copyDirRecursive(templateSrcDir, WWW_DIR);

    const templateManifest = JSON.parse(fs.readFileSync(path.join(WWW_DIR, 'template.json'), 'utf8'));
    const projectJson = {
        format: 'threestage-project',
        version: 1,
        id: templateId,
        name: appName,
        startSceneId: templateManifest.id || templateId,
        scenes: [{
            id: templateManifest.id || templateId,
            name: templateManifest.name || appName,
            template: 'template.json',
            terrainType: templateManifest.terrainType || 'flat'
        }]
    };
    fs.writeFileSync(path.join(WWW_DIR, 'project.json'), `${JSON.stringify(projectJson, null, 4)}\n`);

    // 2. Copy player runtime entry + all lazy numeric JS chunks and patch publicPath
    const excluded = new Set([
        manifest['build/app.js'],
        manifest['build/bootstrap-framework.js'],
        manifest['build/css-theme-default.js']
    ]);
    const jsUrls = new Set(playerScripts);
    for (const [key, url] of Object.entries(manifest)) {
        if (key.endsWith('.js') && typeof url === 'string' && !excluded.has(url) && /^build\/\d+\..+\.js$/.test(key)) {
            jsUrls.add(url);
        }
    }

    for (const rawUrl of jsUrls) {
        const relFromBuild = rawUrl.replace(/^\/build\//, '');
        const srcFile = path.join(APP_BUILD_DIR, relFromBuild);
        const destFile = path.join(WWW_DIR, 'build', relFromBuild);
        if (!fs.existsSync(srcFile)) {
            continue;
        }
        fs.mkdirSync(path.dirname(destFile), {recursive: true});
        if (/^runtime\.[^/]+\.js$/.test(relFromBuild)) {
            const patched = fs.readFileSync(srcFile, 'utf8')
                .replace(/\.p="\/build\/"/g, '.p=new URL("./build/",document.baseURI).href');
            fs.writeFileSync(destFile, patched);
        } else {
            fs.copyFileSync(srcFile, destFile);
        }
    }

    // 3. Copy shared assets if template references models or PBR terrain (e.g. Waldweg)
    if (templateId === 'waldweg') {
        for (const sub of ['models', 'materials', 'images']) {
            const srcSub = path.join(APP_BUILD_DIR, sub);
            if (fs.existsSync(srcSub)) {
                copyDirRecursive(srcSub, path.join(WWW_DIR, 'build', sub));
            }
        }
    }

    // 4. Write clean chrome-free fullscreen index.html (pure game/app canvas without debug HUD)
    const orderedScripts = playerScripts.map((u) => `./${u.replace(/^\/+/, '')}`);
    const scriptTags = orderedScripts.map((src) => `    <script defer src="${src}"></script>`).join('\n');
    const safeTitle = appName.replace(/[<>&"]/g, '');
    const html = `<!DOCTYPE html>
<html lang="de">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
    <meta name="theme-color" content="#04070f" />
    <title>${safeTitle}</title>
    <style>
        *, *::before, *::after { box-sizing: border-box; }
        html, body {
            margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
            background: #04070f; color: #eef4fb;
            font-family: system-ui, -apple-system, sans-serif;
            user-select: none; -webkit-user-select: none; overscroll-behavior: none;
        }
        .app-shell { position: relative; width: 100vw; height: 100dvh; overflow: hidden; }
        .app-stage { width: 100%; height: 100%; }
    </style>
${scriptTags}
</head>
<body>
    <main class="app-shell" id="app-shell">
        <div class="app-stage" id="app-stage" aria-label="${safeTitle}"></div>
    </main>
    <script>
        window.addEventListener('DOMContentLoaded', () => {
            const shell = document.getElementById('app-shell');
            const stage = document.getElementById('app-stage');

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
        });
    </script>
</body>
</html>
`;
    fs.writeFileSync(path.join(WWW_DIR, 'index.html'), html);
}

/**
 * Writes Capacitor configuration and ensures native Android/iOS project shells are synchronized.
 * @param {object} opts Parsed CLI options.
 */
function syncCapacitor(opts) {
    if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(opts.id)) {
        throw new Error(`Ungültige App-ID "${opts.id}". Erwartet wird Reverse-DNS, z. B. "de.smeiser.novacelestial".`);
    }

    const capConfig = {
        appId: opts.id,
        appName: opts.name,
        webDir: 'www',
        backgroundColor: '#04070f',
        server: {
            androidScheme: 'https'
        },
        android: {
            backgroundColor: '#04070f',
            allowMixedContent: false
        },
        ios: {
            backgroundColor: '#04070f',
            contentInset: 'never'
        }
    };
    fs.writeFileSync(path.join(__dirname, 'capacitor.config.json'), `${JSON.stringify(capConfig, null, 4)}\n`);

    const capBin = path.join(__dirname, 'node_modules', '.bin', 'cap');
    if (!fs.existsSync(capBin)) {
        throw new Error('Capacitor ist noch nicht installiert. Bitte zuerst "cd native && npm install" ausführen.');
    }

    const platforms = opts.platform === 'all' ? ['android', 'ios'] : [opts.platform];
    for (const platform of platforms) {
        if (platform !== 'android' && platform !== 'ios') {
            throw new Error(`Unbekannte Plattform "${platform}". Erlaubt: android, ios, all`);
        }
        const platformDir = path.join(__dirname, platform);
        if (!fs.existsSync(platformDir)) {
            run(capBin, ['add', platform], __dirname);
        }
        run(capBin, ['sync', platform], __dirname);
    }
}

/**
 * Builds the Android debug APK using either the reproducible Docker builder or local Gradle/Android SDK.
 * @param {object} opts Parsed CLI options.
 * @returns {string} Path to copied output APK in native/dist/.
 */
function buildAndroidApk(opts) {
    const androidDir = path.join(__dirname, 'android');
    if (!fs.existsSync(androidDir)) {
        throw new Error('native/android/ wurde nicht gefunden.');
    }

    if (opts.docker) {
        run('docker', ['build', '-f', 'Dockerfile.android', '-t', ANDROID_DOCKER_IMAGE, '.'], __dirname);
        run('docker', [
            'run', '--rm',
            '-v', `${__dirname}:/workspace`,
            '-v', 'threestage-gradle-cache:/root/.gradle',
            '-w', '/workspace/android',
            ANDROID_DOCKER_IMAGE,
            './gradlew', 'assembleDebug', '--no-daemon'
        ], __dirname);
    } else if (opts.localGradle) {
        run('./gradlew', ['assembleDebug', '--no-daemon'], androidDir);
    } else {
        console.log('\nAndroid-Projekt synchronisiert in native/android/.');
        console.log('Zum Bauen der APK entweder "--docker" (ohne Android Studio) oder "--local-gradle" anhängen.');
        return null;
    }

    const builtApk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    if (!fs.existsSync(builtApk)) {
        throw new Error(`Erwartete APK nicht gefunden: ${builtApk}`);
    }

    fs.mkdirSync(DIST_DIR, {recursive: true});
    const slug = opts.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'threestage';
    const outApk = path.join(DIST_DIR, `${slug}-debug.apk`);
    fs.copyFileSync(builtApk, outApk);
    const sizeMb = (fs.statSync(outApk).size / (1024 * 1024)).toFixed(2);
    console.log(`\nAPK erfolgreich gebaut: ${outApk} (${sizeMb} MB)`);

    if (opts.install) {
        run('adb', ['install', '-r', outApk], __dirname);
    }
    return outApk;
}

function main() {
    const opts = parseArgs(process.argv.slice(2));
    if (!opts.zip && !opts.template) {
        printHelp();
        process.exit(1);
    }

    if (opts.zip) {
        console.log(`Entpacke ThreeStage Web-App ZIP: ${opts.zip}`);
        prepareFromZip(opts.zip);
    } else {
        console.log(`Erzeuge Standalone-Bundle direkt aus Vorlage "${opts.template}"...`);
        prepareFromTemplate(opts.template, opts.name);
    }

    syncCapacitor(opts);

    if (opts.platform === 'android' || opts.platform === 'all') {
        buildAndroidApk(opts);
    }
    if (opts.platform === 'ios' || opts.platform === 'all') {
        console.log('\niOS-Projekt bereit in native/ios/ (zum Bauen auf macOS: "npx cap open ios" oder GitHub Actions workflow_dispatch).');
    }
}

main();
