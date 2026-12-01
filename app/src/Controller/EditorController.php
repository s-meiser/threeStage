<?php

namespace App\Controller;

use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Profiler\Profiler;
use Symfony\Component\Routing\Attribute\Route;

class EditorController extends AbstractController
{
    #[Route('/', name: 'editor')]
    public function index(#[Autowire(service: 'profiler')] ?Profiler $profiler = null): Response
    {
        $profiler?->disable();

        return $this->render('editor.html.twig');
    }
}
