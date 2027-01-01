<?php

namespace App\Controller;

use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Profiler\Profiler;
use Symfony\Component\Routing\Attribute\Route;

class EditorController extends AbstractController
{
    #[Route('/', name: 'editor', methods: ['GET'])]
    public function index(#[Autowire(service: 'profiler')] ?Profiler $profiler = null): Response
    {
        $profiler?->disable();

        return $this->render('editor.html.twig');
    }

    #[Route('/player', name: 'player', methods: ['GET'])]
    public function player(#[Autowire(service: 'profiler')] ?Profiler $profiler = null): Response
    {
        $profiler?->disable();

        return $this->render('player.html.twig');
    }

    #[Route(
        '/editor/models/hq/{filename}',
        name: 'editor_hq_model',
        requirements: ['filename' => '[A-Za-z0-9._-]+\.glb'],
        methods: ['GET']
    )]
    public function hqModel(
        string $filename,
        #[Autowire('%kernel.project_dir%')] string $projectDir,
        #[Autowire(service: 'profiler')] ?Profiler $profiler = null
    ): Response {
        $profiler?->disable();

        if (basename($filename) !== $filename || !preg_match('/^[A-Za-z0-9._-]+\.glb$/', $filename)) {
            throw $this->createNotFoundException();
        }

        $hqRoot = realpath($projectDir . '/assets/models/hq');
        $filePath = $hqRoot !== false ? realpath($hqRoot . '/' . $filename) : false;
        if ($hqRoot === false || $filePath === false
            || !str_starts_with($filePath, $hqRoot . DIRECTORY_SEPARATOR)
            || !is_file($filePath)
        ) {
            throw $this->createNotFoundException();
        }

        return new BinaryFileResponse($filePath, Response::HTTP_OK, [
            'Content-Type' => 'model/gltf-binary',
        ]);
    }
}
