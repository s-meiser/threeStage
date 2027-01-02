<?php

namespace App\Controller;

use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Profiler\Profiler;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\Routing\Attribute\Route;

/**
 * Proxies asynchronous native app build jobs (Android APK & iOS Xcode project ZIP)
 * to the internal `app-builder` Docker service without exposing Docker sockets to PHP.
 */
class AppExportController extends AbstractController
{
    private const ALLOWED_PLATFORMS = ['android', 'ios-project'];
    private const MAX_BUNDLE_BYTES = 134217728; // 128 MiB

    private function getBuilderBaseUrl(): string
    {
        $url = $_SERVER['APP_BUILDER_URL'] ?? $_ENV['APP_BUILDER_URL'] ?? getenv('APP_BUILDER_URL') ?: '';
        return rtrim(trim((string) $url), '/');
    }

    #[Route('/editor/export/app/capabilities', name: 'editor_app_export_capabilities', methods: ['GET'])]
    public function capabilities(#[Autowire(service: 'profiler')] ?Profiler $profiler = null): JsonResponse
    {
        $profiler?->disable();
        $baseUrl = $this->getBuilderBaseUrl();
        if ($baseUrl === '') {
            return new JsonResponse([
                'builderAvailable' => false,
                'platforms' => [],
            ]);
        }

        $context = stream_context_create([
            'http' => [
                'method' => 'GET',
                'timeout' => 2.0,
                'ignore_errors' => true,
            ],
        ]);
        $raw = @file_get_contents($baseUrl . '/health', false, $context);
        if ($raw === false) {
            return new JsonResponse([
                'builderAvailable' => false,
                'platforms' => [],
            ]);
        }

        $decoded = json_decode($raw, true);
        if (!is_array($decoded) || ($decoded['status'] ?? null) !== 'ok') {
            return new JsonResponse([
                'builderAvailable' => false,
                'platforms' => [],
            ]);
        }

        return new JsonResponse([
            'builderAvailable' => true,
            'platforms' => $decoded['platforms'] ?? [],
            'activeJob' => (bool) ($decoded['activeJob'] ?? false),
            'queuedJobs' => (int) ($decoded['queuedJobs'] ?? 0),
        ]);
    }

    #[Route('/editor/export/app', name: 'editor_app_export_start', methods: ['POST'])]
    public function startBuild(
        Request $request,
        #[Autowire(service: 'profiler')] ?Profiler $profiler = null
    ): JsonResponse {
        $profiler?->disable();
        $baseUrl = $this->getBuilderBaseUrl();
        if ($baseUrl === '') {
            return new JsonResponse([
                'error' => 'Der App-Builder-Service ist in dieser Umgebung nicht konfiguriert.',
            ], Response::HTTP_SERVICE_UNAVAILABLE);
        }

        $platform = strtolower(trim((string) $request->query->get('platform', 'android')));
        $appName = trim((string) $request->query->get('appName', 'ThreeStage App'));
        $appId = trim((string) $request->query->get('appId', 'de.threestage.app'));

        if (!in_array($platform, self::ALLOWED_PLATFORMS, true)) {
            return new JsonResponse(['error' => 'Nicht unterstützte Zielplattform.'], Response::HTTP_BAD_REQUEST);
        }
        if ($appName === '' || mb_strlen($appName) > 64) {
            return new JsonResponse(['error' => 'Bitte einen gültigen App-Namen (1–64 Zeichen) angeben.'], Response::HTTP_BAD_REQUEST);
        }
        if (!preg_match('/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i', $appId) || strlen($appId) > 100) {
            return new JsonResponse([
                'error' => 'Ungültige App-ID (erwartet Reverse-DNS, z. B. de.smeiser.novacelestial).',
            ], Response::HTTP_BAD_REQUEST);
        }

        $payload = $request->getContent();
        $byteLength = strlen($payload);
        if ($byteLength === 0) {
            return new JsonResponse(['error' => 'Leeres Projekt-Bundle empfangen.'], Response::HTTP_BAD_REQUEST);
        }
        if ($byteLength > self::MAX_BUNDLE_BYTES) {
            return new JsonResponse(['error' => 'Projekt-Bundle überschreitet 128 MB.'], Response::HTTP_REQUEST_ENTITY_TOO_LARGE);
        }

        $targetUrl = $baseUrl . '/jobs?' . http_build_query([
            'platform' => $platform,
            'appName' => $appName,
            'appId' => $appId,
        ]);

        $context = stream_context_create([
            'http' => [
                'method' => 'POST',
                'header' => "Content-Type: application/zip\r\nContent-Length: " . $byteLength . "\r\n",
                'content' => $payload,
                'timeout' => 30.0,
                'ignore_errors' => true,
            ],
        ]);
        $raw = @file_get_contents($targetUrl, false, $context);
        if ($raw === false) {
            return new JsonResponse([
                'error' => 'Der App-Builder-Container ist nicht erreichbar. Bitte Docker-Stack mit `docker compose up -d --build` starten.',
            ], Response::HTTP_SERVICE_UNAVAILABLE);
        }

        $statusCode = $this->extractHttpStatus($http_response_header ?? []);
        $decoded = json_decode($raw, true);
        return new JsonResponse(
            is_array($decoded) ? $decoded : ['error' => 'Unerwartete Antwort vom App-Builder.'],
            $statusCode >= 200 ? $statusCode : Response::HTTP_BAD_GATEWAY
        );
    }

    #[Route(
        '/editor/export/app/{jobId}',
        name: 'editor_app_export_status',
        requirements: ['jobId' => '[0-9a-fA-F-]{36}'],
        methods: ['GET']
    )]
    public function status(
        string $jobId,
        #[Autowire(service: 'profiler')] ?Profiler $profiler = null
    ): JsonResponse {
        $profiler?->disable();
        $baseUrl = $this->getBuilderBaseUrl();
        if ($baseUrl === '') {
            return new JsonResponse(['error' => 'App-Builder nicht verfügbar.'], Response::HTTP_SERVICE_UNAVAILABLE);
        }

        $context = stream_context_create([
            'http' => [
                'method' => 'GET',
                'timeout' => 5.0,
                'ignore_errors' => true,
            ],
        ]);
        $raw = @file_get_contents($baseUrl . '/jobs/' . $jobId, false, $context);
        if ($raw === false) {
            return new JsonResponse(['error' => 'Verbindung zum App-Builder unterbrochen.'], Response::HTTP_BAD_GATEWAY);
        }

        $statusCode = $this->extractHttpStatus($http_response_header ?? []);
        $decoded = json_decode($raw, true);
        return new JsonResponse(
            is_array($decoded) ? $decoded : ['error' => 'Ungültige Statusantwort.'],
            $statusCode >= 200 ? $statusCode : Response::HTTP_BAD_GATEWAY
        );
    }

    #[Route(
        '/editor/export/app/{jobId}/download',
        name: 'editor_app_export_download',
        requirements: ['jobId' => '[0-9a-fA-F-]{36}'],
        methods: ['GET']
    )]
    public function download(
        string $jobId,
        #[Autowire(service: 'profiler')] ?Profiler $profiler = null
    ): Response {
        $profiler?->disable();
        $baseUrl = $this->getBuilderBaseUrl();
        if ($baseUrl === '') {
            throw $this->createNotFoundException();
        }

        $context = stream_context_create([
            'http' => [
                'method' => 'GET',
                'timeout' => 60.0,
                'ignore_errors' => true,
            ],
        ]);
        $stream = @fopen($baseUrl . '/jobs/' . $jobId . '/artifact', 'rb', false, $context);
        if ($stream === false) {
            throw $this->createNotFoundException('Build-Artefakt nicht gefunden.');
        }

        $meta = stream_get_meta_data($stream);
        $headers = $meta['wrapper_data'] ?? [];
        $statusCode = $this->extractHttpStatus($headers);
        if ($statusCode !== Response::HTTP_OK) {
            fclose($stream);
            throw $this->createNotFoundException('Build-Artefakt noch nicht bereit oder abgelaufen.');
        }

        $contentType = $this->extractHeader($headers, 'Content-Type') ?? 'application/octet-stream';
        $disposition = $this->extractHeader($headers, 'Content-Disposition') ?? 'attachment; filename="threestage-app.apk"';
        $contentLength = $this->extractHeader($headers, 'Content-Length');

        $responseHeaders = [
            'Content-Type' => $contentType,
            'Content-Disposition' => $disposition,
        ];
        if ($contentLength !== null && ctype_digit($contentLength)) {
            $responseHeaders['Content-Length'] = $contentLength;
        }

        return new StreamedResponse(static function () use ($stream): void {
            fpassthru($stream);
            fclose($stream);
        }, Response::HTTP_OK, $responseHeaders);
    }

    /**
     * @param string[] $headers Raw PHP HTTP wrapper response headers.
     */
    private function extractHttpStatus(array $headers): int
    {
        if (isset($headers[0]) && preg_match('/HTTP\/\S+\s+(\d{3})/', $headers[0], $match)) {
            return (int) $match[1];
        }
        return Response::HTTP_BAD_GATEWAY;
    }

    /**
     * @param string[] $headers Raw PHP HTTP wrapper response headers.
     */
    private function extractHeader(array $headers, string $name): ?string
    {
        $prefix = strtolower($name) . ':';
        foreach ($headers as $line) {
            if (str_starts_with(strtolower($line), $prefix)) {
                return trim(substr($line, strlen($prefix)));
            }
        }
        return null;
    }
}
