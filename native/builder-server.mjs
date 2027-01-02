import {spawn} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const PORT = Number(process.env.PORT || 8090);
const MAX_UPLOAD_BYTES = 128 * 1024 * 1024;
const JOB_TTL_MS = 25 * 60 * 1000;
const JOBS_ROOT = '/tmp/threestage-app-jobs';
const BUILDER_DIR = '/opt/builder';
const CAP_BIN = path.join(BUILDER_DIR, 'node_modules', '.bin', 'cap');

const ALLOWED_PLATFORMS = new Set(['android', 'ios-project']);
const APP_ID_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i;

/** @type {Map<string, object>} */
const jobs = new Map();
/** @type {string[]} */
const queue = [];
let activeJobId = null;

fs.mkdirSync(JOBS_ROOT, {recursive: true});

/**
 * Sends a structured JSON HTTP response.
 * @param {http.ServerResponse} res HTTP response.
 * @param {number} status HTTP status code.
 * @param {object} payload JSON body.
 */
function sendJson(res, status, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body)
    });
    res.end(body);
}

/**
 * Spawns a child process and resolves once it exits with code 0, capturing the tail of output for error diagnostics.
 * @param {string} cmd Executable path or binary name.
 * @param {string[]} args Argument list.
 * @param {{cwd: string, onLine?: (line: string) => void}} options Execution options.
 * @returns {Promise<void>}
 */
function execAsync(cmd, args, {cwd, onLine = null}) {
    return new Promise((resolve, reject) => {
        const proc = spawn(cmd, args, {
            cwd,
            env: {
                ...process.env,
                CAPACITOR_TELEMETRY: 'off',
                GRADLE_OPTS: '-Dorg.gradle.daemon=false -Xmx2048m'
            }
        });
        const tail = [];
        const pushChunk = (chunk) => {
            const text = chunk.toString('utf8');
            for (const line of text.split(/\r?\n/)) {
                const trimmed = line.trim();
                if (!trimmed) {
                    continue;
                }
                tail.push(trimmed);
                if (tail.length > 35) {
                    tail.shift();
                }
                onLine?.(trimmed);
            }
        };
        proc.stdout.on('data', pushChunk);
        proc.stderr.on('data', pushChunk);
        proc.on('error', reject);
        proc.on('close', (code) => {
            if (code === 0) {
                resolve();
            } else {
                reject(new Error(`${cmd} fehlgeschlagen (Exit ${code}): ${tail.slice(-6).join(' | ')}`));
            }
        });
    });
}

/**
 * Sanitizes an app name into a safe filename slug.
 * @param {string} value Raw app name.
 * @returns {string}
 */
function toSlug(value) {
    return String(value || 'threestage')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'threestage';
}

/**
 * Validates that every extracted file stays strictly inside targetDir (Zip-Slip protection).
 * @param {string} zipPath Uploaded archive path.
 * @param {string} targetDir Destination directory.
 */
async function safeUnzip(zipPath, targetDir) {
    const entries = [];
    await execAsync('unzip', ['-Z1', zipPath], {
        cwd: targetDir,
        onLine: (line) => entries.push(line)
    });
    const resolvedRoot = path.resolve(targetDir);
    for (const entry of entries) {
        const normalized = path.resolve(resolvedRoot, entry);
        if (!normalized.startsWith(`${resolvedRoot}${path.sep}`) && normalized !== resolvedRoot) {
            throw new Error(`Unsicherer Pfad im ZIP-Archiv abgelehnt: ${entry}`);
        }
    }
    await execAsync('unzip', ['-q', '-o', zipPath, '-d', targetDir], {cwd: targetDir});
}

/**
 * Runs a single queued build job (Android APK via Gradle or iOS Xcode project ZIP via Capacitor).
 * @param {object} job Mutable job descriptor.
 */
async function executeJob(job) {
    const jobDir = job.dir;
    const wwwDir = path.join(jobDir, 'www');
    const outDir = path.join(jobDir, 'out');
    fs.mkdirSync(wwwDir, {recursive: true});
    fs.mkdirSync(outDir, {recursive: true});

    try {
        job.status = 'running';
        job.stage = 'Entpacke exportiertes Web-App-Bundle…';
        job.progress = 15;
        await safeUnzip(job.zipPath, wwwDir);
        if (!fs.existsSync(path.join(wwwDir, 'index.html'))) {
            throw new Error('Das hochgeladene Bundle enthält keine index.html.');
        }

        // Link pre-installed Capacitor node_modules into the isolated job directory
        fs.symlinkSync(path.join(BUILDER_DIR, 'node_modules'), path.join(jobDir, 'node_modules'), 'dir');
        fs.writeFileSync(path.join(jobDir, 'package.json'), JSON.stringify({
            name: toSlug(job.appName),
            version: '1.0.0',
            private: true
        }, null, 2));
        fs.writeFileSync(path.join(jobDir, 'capacitor.config.json'), JSON.stringify({
            appId: job.appId,
            appName: job.appName,
            webDir: 'www',
            backgroundColor: '#04070f',
            server: {androidScheme: 'https'},
            android: {backgroundColor: '#04070f', allowMixedContent: false},
            ios: {backgroundColor: '#04070f', contentInset: 'never'}
        }, null, 2));

        const slug = toSlug(job.appName);

        if (job.platform === 'android') {
            job.stage = 'Erzeuge Capacitor-Android-Projekt…';
            job.progress = 30;
            await execAsync(CAP_BIN, ['add', 'android'], {cwd: jobDir});

            job.stage = 'Synchronisiere 3D-Assets & Runtime…';
            job.progress = 42;
            await execAsync(CAP_BIN, ['sync', 'android'], {cwd: jobDir});

            job.stage = 'Gradle kompiliert Android-APK…';
            job.progress = 55;
            const androidDir = path.join(jobDir, 'android');
            let taskCount = 0;
            await execAsync('./gradlew', ['assembleDebug', '--no-daemon'], {
                cwd: androidDir,
                onLine: (line) => {
                    if (line.startsWith('> Task ')) {
                        taskCount++;
                        job.progress = Math.min(94, 55 + Math.round(taskCount * 0.45));
                    }
                }
            });

            const builtApk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
            if (!fs.existsSync(builtApk)) {
                throw new Error('Gradle hat keine app-debug.apk erzeugt.');
            }
            const filename = `${slug}-android-debug.apk`;
            const artifactPath = path.join(outDir, filename);
            fs.copyFileSync(builtApk, artifactPath);

            job.artifactPath = artifactPath;
            job.filename = filename;
            job.contentType = 'application/vnd.android.package-archive';
            job.sizeBytes = fs.statSync(artifactPath).size;
        } else if (job.platform === 'ios-project') {
            job.stage = 'Erzeuge Capacitor-iOS-Projekt (Xcode)…';
            job.progress = 35;
            await execAsync(CAP_BIN, ['add', 'ios'], {cwd: jobDir});

            job.stage = 'Synchronisiere 3D-Assets für iOS…';
            job.progress = 60;
            await execAsync(CAP_BIN, ['sync', 'ios'], {cwd: jobDir});

            job.stage = 'Packe Xcode-Projektarchiv…';
            job.progress = 85;
            const filename = `${slug}-ios-xcode.zip`;
            const artifactPath = path.join(outDir, filename);
            await execAsync('zip', ['-qr', artifactPath, 'ios', 'www', 'capacitor.config.json', 'package.json'], {
                cwd: jobDir
            });

            job.artifactPath = artifactPath;
            job.filename = filename;
            job.contentType = 'application/zip';
            job.sizeBytes = fs.statSync(artifactPath).size;
        }

        job.status = 'done';
        job.stage = 'Fertig! Download bereit.';
        job.progress = 100;
        job.finishedAt = Date.now();
    } catch (error) {
        job.status = 'failed';
        job.stage = 'Build fehlgeschlagen';
        job.error = error instanceof Error ? error.message : String(error);
        job.finishedAt = Date.now();
    }
}

/**
 * Processes queued build jobs strictly serially (1 at a time) to avoid CPU/RAM spikes.
 */
async function processQueue() {
    if (activeJobId || queue.length === 0) {
        return;
    }
    const nextId = queue.shift();
    const job = jobs.get(nextId);
    if (!job) {
        void processQueue();
        return;
    }
    activeJobId = nextId;
    try {
        await executeJob(job);
    } finally {
        activeJobId = null;
        void processQueue();
    }
}

/**
 * Periodically removes expired build artifacts and temp directories.
 */
setInterval(() => {
    const now = Date.now();
    for (const [jobId, job] of jobs) {
        if (jobId === activeJobId || queue.includes(jobId)) {
            continue;
        }
        const refTime = job.finishedAt || job.createdAt;
        if (now - refTime > JOB_TTL_MS) {
            fs.rmSync(job.dir, {recursive: true, force: true});
            jobs.delete(jobId);
        }
    }
}, 60_000).unref();

const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://localhost:${PORT}`);

    if (req.method === 'GET' && url.pathname === '/health') {
        return sendJson(res, 200, {
            status: 'ok',
            platforms: ['android', 'ios-project'],
            activeJob: Boolean(activeJobId),
            queuedJobs: queue.length
        });
    }

    if (req.method === 'POST' && url.pathname === '/jobs') {
        const platform = (url.searchParams.get('platform') || 'android').trim().toLowerCase();
        const appName = (url.searchParams.get('appName') || 'ThreeStage App').trim().slice(0, 64) || 'ThreeStage App';
        const appId = (url.searchParams.get('appId') || 'de.threestage.app').trim();

        if (!ALLOWED_PLATFORMS.has(platform)) {
            return sendJson(res, 400, {error: `Nicht unterstützte Plattform: ${platform}`});
        }
        if (!APP_ID_PATTERN.test(appId) || appId.length > 100) {
            return sendJson(res, 400, {error: 'Ungültige App-ID (erwartet Reverse-DNS, z. B. de.smeiser.novacelestial).'});
        }

        const jobId = crypto.randomUUID();
        const dir = path.join(JOBS_ROOT, jobId);
        fs.mkdirSync(dir, {recursive: true});
        const zipPath = path.join(dir, 'bundle.zip');
        const writer = fs.createWriteStream(zipPath);

        let received = 0;
        let aborted = false;

        req.on('data', (chunk) => {
            if (aborted) {
                return;
            }
            received += chunk.length;
            if (received > MAX_UPLOAD_BYTES) {
                aborted = true;
                writer.destroy();
                fs.rmSync(dir, {recursive: true, force: true});
                sendJson(res, 413, {error: 'Projekt-Bundle überschreitet das 128-MB-Limit.'});
                req.destroy();
                return;
            }
            writer.write(chunk);
        });

        req.on('end', () => {
            if (aborted) {
                return;
            }
            writer.end(() => {
                if (received === 0) {
                    fs.rmSync(dir, {recursive: true, force: true});
                    return sendJson(res, 400, {error: 'Leeres Projekt-Bundle empfangen.'});
                }
                const job = {
                    jobId,
                    platform,
                    appName,
                    appId,
                    dir,
                    zipPath,
                    status: 'queued',
                    stage: queue.length > 0 || activeJobId ? 'In Warteschlange…' : 'Starte Build…',
                    progress: 5,
                    filename: null,
                    contentType: null,
                    sizeBytes: null,
                    artifactPath: null,
                    error: null,
                    createdAt: Date.now(),
                    finishedAt: null
                };
                jobs.set(jobId, job);
                queue.push(jobId);
                void processQueue();
                sendJson(res, 202, {
                    jobId: job.jobId,
                    status: job.status,
                    stage: job.stage,
                    progress: job.progress
                });
            });
        });

        req.on('error', () => {
            aborted = true;
            writer.destroy();
            fs.rmSync(dir, {recursive: true, force: true});
        });
        return;
    }

    const statusMatch = url.pathname.match(/^\/jobs\/([0-9a-f-]{36})$/i);
    if (req.method === 'GET' && statusMatch) {
        const job = jobs.get(statusMatch[1]);
        if (!job) {
            return sendJson(res, 404, {error: 'Build-Job nicht gefunden oder abgelaufen.'});
        }
        return sendJson(res, 200, {
            jobId: job.jobId,
            platform: job.platform,
            status: job.status,
            stage: job.stage,
            progress: job.progress,
            filename: job.filename,
            sizeBytes: job.sizeBytes,
            error: job.error
        });
    }

    const artifactMatch = url.pathname.match(/^\/jobs\/([0-9a-f-]{36})\/artifact$/i);
    if (req.method === 'GET' && artifactMatch) {
        const job = jobs.get(artifactMatch[1]);
        if (!job || job.status !== 'done' || !job.artifactPath || !fs.existsSync(job.artifactPath)) {
            return sendJson(res, 404, {error: 'Build-Artefakt nicht bereit oder abgelaufen.'});
        }
        res.writeHead(200, {
            'Content-Type': job.contentType || 'application/octet-stream',
            'Content-Length': job.sizeBytes,
            'Content-Disposition': `attachment; filename="${job.filename}"`
        });
        fs.createReadStream(job.artifactPath).pipe(res);
        return;
    }

    sendJson(res, 404, {error: 'Endpoint nicht gefunden.'});
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`ThreeStage App-Builder bereit auf Port ${PORT}`);
});
