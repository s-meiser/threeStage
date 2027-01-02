<?php

namespace App\Controller;

use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

/**
 * Local Project Bridge controller (Adobe Dynamic Link / Godot-style external game folder sync).
 * Allows ThreeStage to discover, initialize, read, save scenes (`scenes/project.json`), and serve
 * live ES6 scripts and assets from a mounted local game project folder (e.g. `nova-celestial`).
 */
class ProjectBridgeController extends AbstractController
{
    private const MANIFEST_FILE = 'threestage.project.json';
    private const DEFAULT_SCENES_FILE = 'scenes/project.json';
    private const DEFAULT_ENTRY_MODULE = 'src/main.js';
    private const MAX_PROJECT_BYTES = 64 * 1024 * 1024;
    private const MAX_BUNDLE_FILES = 400;

    private const IGNORED_ROOT_DIRS = [
        'ThreeStage',
        'threeStage',
        'node_modules',
        'vendor',
        'dist',
        'build',
    ];

    private const MIME_BY_EXTENSION = [
        'js' => 'text/javascript; charset=utf-8',
        'mjs' => 'text/javascript; charset=utf-8',
        'css' => 'text/css; charset=utf-8',
        'html' => 'text/html; charset=utf-8',
        'json' => 'application/json; charset=utf-8',
        'svg' => 'image/svg+xml',
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'webp' => 'image/webp',
        'glb' => 'model/gltf-binary',
        'gltf' => 'model/gltf+json',
        'bin' => 'application/octet-stream',
        'woff2' => 'font/woff2',
        'ogg' => 'audio/ogg',
        'mp3' => 'audio/mpeg',
        'wav' => 'audio/wav',
    ];

    /**
     * Lists all discoverable project directories under the configured projects root.
     */
    #[Route('/editor/bridge/projects', name: 'editor_bridge_list', methods: ['GET'])]
    public function listProjects(): JsonResponse
    {
        $root = $this->resolveProjectsRoot();
        if ($root === null) {
            return new JsonResponse([
                'available' => false,
                'projects' => [],
                'message' => 'Kein lokales Projektverzeichnis gemountet (THREESTAGE_PROJECTS_ROOT).',
            ]);
        }

        $entries = @scandir($root);
        if (!is_array($entries)) {
            return new JsonResponse([
                'available' => false,
                'projects' => [],
                'message' => 'Projektverzeichnis konnte nicht gelesen werden.',
            ]);
        }

        $projects = [];
        foreach ($entries as $entry) {
            if ($entry === '.' || $entry === '..' || str_starts_with($entry, '.')) {
                continue;
            }
            if (in_array($entry, self::IGNORED_ROOT_DIRS, true) || !preg_match('/^[A-Za-z0-9._-]{1,80}$/', $entry)) {
                continue;
            }
            $dir = $root . DIRECTORY_SEPARATOR . $entry;
            if (!is_dir($dir)) {
                continue;
            }

            $manifest = $this->readManifest($dir);
            $scenesFile = $manifest['scenesFile'] ?? self::DEFAULT_SCENES_FILE;
            $entryModule = $manifest['entryModule'] ?? self::DEFAULT_ENTRY_MODULE;
            $hasScenes = is_file($dir . DIRECTORY_SEPARATOR . $scenesFile);
            $hasEntryModule = is_file($dir . DIRECTORY_SEPARATOR . $entryModule);

            $projects[] = [
                'slug' => $entry,
                'name' => $manifest['name'] ?? $entry,
                'linked' => $manifest !== null,
                'hasScenes' => $hasScenes,
                'hasEntryModule' => $hasEntryModule,
                'scenesFile' => $scenesFile,
                'entryModule' => $entryModule,
            ];
        }

        usort($projects, static function (array $a, array $b): int {
            if ($a['linked'] !== $b['linked']) {
                return $a['linked'] ? -1 : 1;
            }
            return strcasecmp($a['slug'], $b['slug']);
        });

        return new JsonResponse([
            'available' => true,
            'projects' => $projects,
        ]);
    }

    /**
     * Links an existing folder or creates a new ThreeStage Bridge game folder with clean starter files.
     */
    #[Route('/editor/bridge/projects/{slug}/init', name: 'editor_bridge_init', methods: ['POST'], requirements: ['slug' => '[A-Za-z0-9._-]{1,80}'])]
    public function initProject(string $slug, Request $request): JsonResponse
    {
        $root = $this->resolveProjectsRoot();
        if ($root === null) {
            return new JsonResponse(['error' => 'Projekt-Bridge ist nicht konfiguriert.'], Response::HTTP_SERVICE_UNAVAILABLE);
        }

        if (in_array($slug, self::IGNORED_ROOT_DIRS, true) || str_starts_with($slug, '.')) {
            return new JsonResponse(['error' => 'Dieser Ordnername ist reserviert.'], Response::HTTP_BAD_REQUEST);
        }

        $payload = json_decode((string) $request->getContent(), true);
        if (!is_array($payload)) {
            $payload = [];
        }

        $projectDir = $root . DIRECTORY_SEPARATOR . $slug;
        if (!is_dir($projectDir) && !@mkdir($projectDir, 0775, true)) {
            return new JsonResponse(['error' => 'Projektordner konnte nicht erstellt werden.'], Response::HTTP_INTERNAL_SERVER_ERROR);
        }

        $resolvedDir = realpath($projectDir);
        if ($resolvedDir === false || !$this->isInsideRoot($resolvedDir, $root)) {
            return new JsonResponse(['error' => 'Ungültiger Projektpfad.'], Response::HTTP_FORBIDDEN);
        }

        $existingManifest = $this->readManifest($resolvedDir);
        $displayName = trim((string) ($payload['name'] ?? $existingManifest['name'] ?? $slug)) ?: $slug;
        $manifest = [
            'format' => 'threestage-bridge',
            'version' => 1,
            'name' => $displayName,
            'scenesFile' => $existingManifest['scenesFile'] ?? self::DEFAULT_SCENES_FILE,
            'entryModule' => $existingManifest['entryModule'] ?? self::DEFAULT_ENTRY_MODULE,
            'assetsDir' => $existingManifest['assetsDir'] ?? 'assets',
        ];

        $this->ensureDirectory($resolvedDir . DIRECTORY_SEPARATOR . 'scenes');
        $this->ensureDirectory($resolvedDir . DIRECTORY_SEPARATOR . 'src');
        $this->ensureDirectory($resolvedDir . DIRECTORY_SEPARATOR . 'assets' . DIRECTORY_SEPARATOR . 'models');

        file_put_contents(
            $resolvedDir . DIRECTORY_SEPARATOR . self::MANIFEST_FILE,
            json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n"
        );

        $entryPath = $resolvedDir . DIRECTORY_SEPARATOR . $manifest['entryModule'];
        if (!is_file($entryPath)) {
            $this->ensureDirectory(dirname($entryPath));
            file_put_contents($entryPath, $this->buildStarterEntryModule($displayName));
        }

        return new JsonResponse([
            'slug' => $slug,
            'manifest' => $manifest,
            'hasScenes' => is_file($resolvedDir . DIRECTORY_SEPARATOR . $manifest['scenesFile']),
            'entryModuleUrl' => $this->buildFileUrl($slug, $manifest['entryModule']),
        ]);
    }

    /**
     * Loads the linked project's manifest, serialized ThreeStage scenes document, and bundleable file list.
     */
    #[Route('/editor/bridge/projects/{slug}/project', name: 'editor_bridge_load', methods: ['GET'], requirements: ['slug' => '[A-Za-z0-9._-]{1,80}'])]
    public function loadProject(string $slug): JsonResponse
    {
        $projectDir = $this->resolveProjectDirectory($slug);
        if ($projectDir === null) {
            return new JsonResponse(['error' => 'Projektordner nicht gefunden.'], Response::HTTP_NOT_FOUND);
        }

        $manifest = $this->readManifest($projectDir) ?? [
            'format' => 'threestage-bridge',
            'version' => 1,
            'name' => $slug,
            'scenesFile' => self::DEFAULT_SCENES_FILE,
            'entryModule' => self::DEFAULT_ENTRY_MODULE,
            'assetsDir' => 'assets',
        ];

        $scenesPath = $this->resolveSafeChildPath($projectDir, (string) ($manifest['scenesFile'] ?? self::DEFAULT_SCENES_FILE));
        $document = null;
        if ($scenesPath !== null && is_file($scenesPath)) {
            $raw = @file_get_contents($scenesPath);
            // Decode as stdClass (associative: false) so empty JSON objects (`{}`) are preserved instead of becoming `[]`.
            $decoded = is_string($raw) ? json_decode($raw, false) : null;
            if ($decoded instanceof \stdClass) {
                $document = $decoded;
            }
        }

        $entryModule = (string) ($manifest['entryModule'] ?? self::DEFAULT_ENTRY_MODULE);
        $entryPath = $this->resolveSafeChildPath($projectDir, $entryModule);
        $hasEntryModule = $entryPath !== null && is_file($entryPath);

        return new JsonResponse([
            'slug' => $slug,
            'manifest' => $manifest,
            'document' => $document,
            'hasEntryModule' => $hasEntryModule,
            'entryModuleUrl' => $hasEntryModule ? $this->buildFileUrl($slug, $entryModule) : null,
            'bundleFiles' => $this->collectBundleFiles($projectDir, $manifest),
        ]);
    }

    /**
     * Persists the Editor's multi-scene project document directly into `<project>/scenes/project.json`.
     */
    #[Route('/editor/bridge/projects/{slug}/project', name: 'editor_bridge_save', methods: ['PUT'], requirements: ['slug' => '[A-Za-z0-9._-]{1,80}'])]
    public function saveProject(string $slug, Request $request): JsonResponse
    {
        $projectDir = $this->resolveProjectDirectory($slug);
        if ($projectDir === null) {
            return new JsonResponse(['error' => 'Projektordner nicht gefunden.'], Response::HTTP_NOT_FOUND);
        }

        $rawBody = (string) $request->getContent();
        if (strlen($rawBody) > self::MAX_PROJECT_BYTES) {
            return new JsonResponse(['error' => 'Projektdokument überschreitet das 64-MB-Limit.'], Response::HTTP_REQUEST_ENTITY_TOO_LARGE);
        }

        // Decode as stdClass (associative: false) so empty JSON objects (`{}`) survive round-trips intact.
        $decoded = json_decode($rawBody, false);
        if (!$decoded instanceof \stdClass) {
            return new JsonResponse(['error' => 'Ungültiges JSON-Projektdokument.'], Response::HTTP_BAD_REQUEST);
        }

        $docName = (isset($decoded->name) && is_string($decoded->name)) ? trim($decoded->name) : '';
        $manifest = $this->readManifest($projectDir) ?? [
            'format' => 'threestage-bridge',
            'version' => 1,
            'name' => $docName !== '' ? $docName : $slug,
            'scenesFile' => self::DEFAULT_SCENES_FILE,
            'entryModule' => self::DEFAULT_ENTRY_MODULE,
            'assetsDir' => 'assets',
        ];

        $scenesFile = (string) ($manifest['scenesFile'] ?? self::DEFAULT_SCENES_FILE);
        $scenesPath = $this->resolveSafeChildPath($projectDir, $scenesFile, true);
        if ($scenesPath === null) {
            return new JsonResponse(['error' => 'Ungültiger Zieldateipfad für scenesFile.'], Response::HTTP_BAD_REQUEST);
        }

        $this->ensureDirectory(dirname($scenesPath));
        $written = @file_put_contents(
            $scenesPath,
            json_encode($decoded, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n"
        );
        if ($written === false) {
            return new JsonResponse(['error' => 'Projektdatei konnte nicht geschrieben werden.'], Response::HTTP_INTERNAL_SERVER_ERROR);
        }

        if ($docName !== '') {
            $manifest['name'] = $docName;
        }
        @file_put_contents(
            $projectDir . DIRECTORY_SEPARATOR . self::MANIFEST_FILE,
            json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n"
        );

        return new JsonResponse([
            'saved' => true,
            'slug' => $slug,
            'path' => $scenesFile,
            'bytes' => $written,
        ]);
    }

    /**
     * Serves live ES6 modules, CSS, JSON, textures, and GLB assets from a linked Bridge project.
     */
    #[Route('/editor/bridge/projects/{slug}/files/{path}', name: 'editor_bridge_file', methods: ['GET'], requirements: ['slug' => '[A-Za-z0-9._-]{1,80}', 'path' => '.+'])]
    public function serveFile(string $slug, string $path): Response
    {
        $projectDir = $this->resolveProjectDirectory($slug);
        if ($projectDir === null) {
            return new Response('Projekt nicht gefunden.', Response::HTTP_NOT_FOUND);
        }

        $resolvedFile = $this->resolveSafeChildPath($projectDir, $path);
        if ($resolvedFile === null || !is_file($resolvedFile)) {
            return new Response('Datei nicht gefunden.', Response::HTTP_NOT_FOUND);
        }

        $extension = strtolower(pathinfo($resolvedFile, PATHINFO_EXTENSION));
        $contentType = self::MIME_BY_EXTENSION[$extension] ?? 'application/octet-stream';

        // Serve HTML files via regular Response (BinaryFileResponse throws when Symfony dev listeners touch text/html).
        if ($extension === 'html') {
            $body = @file_get_contents($resolvedFile);
            if ($body === false) {
                return new Response('Datei konnte nicht gelesen werden.', Response::HTTP_INTERNAL_SERVER_ERROR);
            }
            return new Response($body, Response::HTTP_OK, [
                'Content-Type' => $contentType,
                'Cache-Control' => 'no-store, no-cache, must-revalidate',
            ]);
        }

        $response = new BinaryFileResponse($resolvedFile);
        $response->headers->set('Content-Type', $contentType);
        $response->headers->set('Cache-Control', 'no-store, no-cache, must-revalidate');
        return $response;
    }

    /**
     * Resolves and validates the mounted projects root directory.
     */
    private function resolveProjectsRoot(): ?string
    {
        $configured = trim((string) ($_ENV['THREESTAGE_PROJECTS_ROOT'] ?? getenv('THREESTAGE_PROJECTS_ROOT') ?: ''));
        if ($configured === '') {
            return null;
        }
        $real = realpath($configured);
        return ($real !== false && is_dir($real)) ? $real : null;
    }

    /**
     * Resolves a validated project folder inside the projects root.
     */
    private function resolveProjectDirectory(string $slug): ?string
    {
        $root = $this->resolveProjectsRoot();
        if ($root === null || in_array($slug, self::IGNORED_ROOT_DIRS, true) || str_starts_with($slug, '.')) {
            return null;
        }
        if (!preg_match('/^[A-Za-z0-9._-]{1,80}$/', $slug)) {
            return null;
        }
        $real = realpath($root . DIRECTORY_SEPARATOR . $slug);
        if ($real === false || !is_dir($real) || !$this->isInsideRoot($real, $root)) {
            return null;
        }
        return $real;
    }

    /**
     * Resolves a relative path safely inside `$projectDir`, rejecting traversal, symlinks outside root,
     * and hidden dot segments (such as `.git` or `.env`).
     */
    private function resolveSafeChildPath(string $projectDir, string $relativePath, bool $allowMissing = false): ?string
    {
        $normalized = str_replace('\\', '/', trim($relativePath, "/ \t\n\r"));
        if ($normalized === '' || str_contains($normalized, "\0")) {
            return null;
        }

        $segments = explode('/', $normalized);
        foreach ($segments as $segment) {
            if ($segment === '' || $segment === '.' || $segment === '..' || str_starts_with($segment, '.')) {
                return null;
            }
            if ($segment === 'node_modules' || $segment === 'vendor') {
                return null;
            }
        }

        $candidate = $projectDir . DIRECTORY_SEPARATOR . implode(DIRECTORY_SEPARATOR, $segments);
        if (!$allowMissing) {
            $real = realpath($candidate);
            if ($real === false || !$this->isInsideRoot($real, $projectDir)) {
                return null;
            }
            return $real;
        }

        $parentDir = dirname($candidate);
        $realParent = realpath($parentDir);
        if ($realParent !== false && !$this->isInsideRoot($realParent, $projectDir)) {
            return null;
        }
        return $candidate;
    }

    /**
     * Checks that `$path` is strictly inside `$root`.
     */
    private function isInsideRoot(string $path, string $root): bool
    {
        $prefix = rtrim($root, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
        return $path === $root || str_starts_with($path, $prefix);
    }

    /**
     * Reads `threestage.project.json` if present and valid.
     *
     * @return array<string, mixed>|null
     */
    private function readManifest(string $projectDir): ?array
    {
        $path = $projectDir . DIRECTORY_SEPARATOR . self::MANIFEST_FILE;
        if (!is_file($path)) {
            return null;
        }
        $raw = @file_get_contents($path);
        $decoded = is_string($raw) ? json_decode($raw, true) : null;
        return is_array($decoded) ? $decoded : null;
    }

    /**
     * Collects all relative file paths under `src/` and `assets/` that should be bundled into standalone
     * Web-App / Offline-PWA / Android-APK exports.
     *
     * @param array<string, mixed> $manifest
     * @return list<string>
     */
    private function collectBundleFiles(string $projectDir, array $manifest): array
    {
        $roots = ['src'];
        $assetsDir = trim((string) ($manifest['assetsDir'] ?? 'assets'), '/');
        if ($assetsDir !== '' && !in_array($assetsDir, $roots, true)) {
            $roots[] = $assetsDir;
        }

        $files = [];
        foreach ($roots as $subRoot) {
            $dirPath = $this->resolveSafeChildPath($projectDir, $subRoot);
            if ($dirPath === null || !is_dir($dirPath)) {
                continue;
            }
            $iterator = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($dirPath, \FilesystemIterator::SKIP_DOTS)
            );
            foreach ($iterator as $fileInfo) {
                if (count($files) >= self::MAX_BUNDLE_FILES) {
                    break 2;
                }
                if (!$fileInfo->isFile()) {
                    continue;
                }
                $realFile = $fileInfo->getRealPath();
                if ($realFile === false || !$this->isInsideRoot($realFile, $projectDir)) {
                    continue;
                }
                $rel = str_replace('\\', '/', substr($realFile, strlen($projectDir) + 1));
                $parts = explode('/', $rel);
                $blocked = false;
                foreach ($parts as $part) {
                    if (str_starts_with($part, '.') || $part === 'node_modules' || $part === 'vendor') {
                        $blocked = true;
                        break;
                    }
                }
                if ($blocked) {
                    continue;
                }
                $ext = strtolower(pathinfo($realFile, PATHINFO_EXTENSION));
                if (!isset(self::MIME_BY_EXTENSION[$ext])) {
                    continue;
                }
                $files[] = $rel;
            }
        }
        sort($files);
        return $files;
    }

    /**
     * Builds the HTTP file-serving URL for a file inside a Bridge project.
     */
    private function buildFileUrl(string $slug, string $relativePath): string
    {
        $encoded = ltrim($relativePath, '/')
                |> (fn($x) => explode('/', $x))
                |> (fn($x) => array_map('rawurlencode', $x))
                |> (fn($x) => implode('/', $x));
        return sprintf('/editor/bridge/projects/%s/files/%s', rawurlencode($slug), $encoded);
    }

    /**
     * Creates a directory recursively when missing.
     */
    private function ensureDirectory(string $dir): void
    {
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }
    }

    /**
     * Generates a clean, zero-dependency ES6 starter entry module for newly linked Bridge projects.
     */
    private function buildStarterEntryModule(string $projectName): string
    {
        $safeName = addslashes($projectName);
        return <<<JS
/**
 * {$projectName} — ThreeStage Project Bridge Entry Module (ES6)
 *
 * Bearbeite diese Datei (und beliebige importierte Module unter ./src/) direkt in deiner IDE.
 * Im ThreeStage Runtime-Player (oder beim 1-Klick Android-APK-Export) werden diese Lifecycle-Hooks
 * automatisch mit der aktiven 3D-Szene und der ctx.ui HUD-API verbunden.
 */

export function onStart(ctx) {
    ctx.log('Bridge-Projekt gestartet:', '{$safeName}');
    ctx.ui.toast('{$safeName} verbunden (ThreeStage Bridge)');
}

export function onUpdate(ctx, dt) {
    // Pro-Frame-Logik (z. B. drehende Planeten, Flottenbewegung)
}

export function onClick(ctx, hit) {
    if (hit?.name) {
        ctx.ui.toast('Angeklickt: ' + hit.name);
    }
}

export function onStop(ctx) {
    // Optionales Aufräumen beim Szenenwechsel oder Neuladen
}
JS;
    }
}
