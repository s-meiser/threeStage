<p align="center">
  <img src="docs/threestage-logo.svg" alt="ThreeStage — Your World. Your Stage." width="340" />
</p>

<p align="center">
  <strong>ThreeStage: A browser-based 3D scene and terrain editor built from scratch on Three.js.</strong>
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#workspaces">Workspaces</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#attributions">Attributions</a>
</p>

<p align="center">
  <img src="docs/layout-workspace.png" alt="ThreeStage Layout Workspace — Scene Outliner & Object Inspector" width="100%" />
</p>

**ThreeStage** is a self-hosted, web-native 3D scene and terrain editor powered by **Three.js**, **Stimulus**, **Webpack Encore**, and **Symfony 8.1**. It pairs a familiar desktop-grade dark UI—hierarchical layer management, live transform & material inspectors, bounding-box selection, and viewport camera controls—with a clean modular JSON document format and one-click `.zip` template packaging.

---

## Highlights

- **Familiar Studio Workflow** — Dedicated **Layout** and **Modeling** workspaces with a hierarchical layer outliner, custom groups & subgroups, drag-and-drop reordering, visibility & viewport lock toggles (with inheritance), undo/redo (`Ctrl+Z` / `Ctrl+Y`), and real-time property inspectors.
- **Procedural & Sculpted Terrain** — Combine custom heightfields, procedural path and ground textures, instanced scatter systems (grass & stones with per-layer visibility), and click-to-place non-destructive terrain modifiers (such as Gaussian hills via the dedicated Terrain tool menu).
- **Global Asset Browser, Procedural Models & Lazy Loading** — Browse categorized, searchable `.glb` and procedural 3D assets (including 3D waypoint pins and the lightweight WebGL `TreeA` curve-and-leaf reconstruction) from the Asset Browser or the categorized Cube+ add menu with on-demand loading and shared resource caching.
- **Modular Scene Templates** — Boot into a clean wireframe `Empty` stage or load complete multi-asset worlds like `Waldweg` (`project.json`, `camera.json`, `environment.json`, `terrain.json`, `objects.json`, `markers.json`, `placements.json`, procedural `TreeA`, and shared `.glb` models).
- **Local Snapshots & Dual-Quality ZIP Export** — Save work-in-progress instantaneously to browser `localStorage` or export either a lightweight **Web ZIP** (procedural terrain JSONs + only used `.webp.glb` and `Procedural/` asset packages) or a full-resolution **HQ Archive ZIP** (uncompressed HQ `.glb` sources, `Procedural/` packages, and baked `terrain.glb`).
- **Clean ES6 Class Architecture** — Every editor subsystem (viewport, controls, terrain, panels, serialization, and template loading) is implemented as a standalone ES6 class with centralized configuration constants.

---

## Workspaces

<p align="center">
  <img src="docs/modeling-workspace.png" alt="ThreeStage Modeling Workspace — Bounding-Box Selection & Transform Inspector" width="100%" />
</p>

| Workspace | Purpose & Tools |
| :--- | :--- |
| **Layout** | Organize the full scene graph (`Lights`, `Landscape`, `Scatter`, `Models`, and custom user groups), toggle object/instance visibility and 3D viewport locks (inherited by child layers), reorder nodes via drag-and-drop, jump directly to waypoints (`#1 - Waypoint`), and tune camera projection, fog, sky, exposure, and shadow parameters. |
| **Modeling** | Split sidebar with a compact categorized scene overview (`Models`, `Waypoints`, `Terrain`, `Scatter`) on top and a pure context inspector below. Place customizable 3D waypoint pins (badge text, rotation/scale, camera billboard), `.glb` models, or procedural reconstructions via the categorized **Cube+ menu** or searchable **Asset Browser**, sculpt the ground with the dedicated **Terrain tool button** (click-to-place Gaussian hills), hover & select with distinct 3D bounding boxes, drag objects smoothly across the terrain, scale uniformly or per-axis, and configure declarative click interactions (`section`, `url`, `event`). |

---

## Quick Start

### Run with Docker (Recommended)

Clone the repository, create your local `.env` file, and start the PHP 8.5-FPM + Nginx stack from the project root:

```bash
git clone https://github.com/s-meiser/threeStage.git
cd threeStage
cp app/.env.example app/.env
docker compose --env-file ./app/.env up -d --build
```

Open **`http://localhost:5547/`** in your browser (configurable via `HTTP_PORT`).

### Local Development (`app/`)

Create `.env`, install PHP dependencies, and warm the Symfony cache:

```bash
cd app
cp .env.example .env
composer install
php bin/console cache:clear
```

Install Node dependencies and compile frontend assets via Webpack Encore:

```bash
npm install
npm run dev      # one-off development build
npm run watch    # rebuild on file changes
npm run build    # optimized production bundle
```

Alternatively, serve the application locally using the Symfony CLI:

```bash
symfony server:start
```

---

## Architecture

ThreeStage separates server delivery (Symfony + Twig + Encore) from a pure ES6 client-side editor engine:

```text
ThreeStage/
├── compose.yaml                          # Local PHP-FPM & Nginx stack (port 5547)
├── Dockerfile                            # PHP 8.5-FPM Alpine image
├── docs/                                 # Branding & workspace screenshots
└── app/
    ├── src/Controller/EditorController.php
    ├── templates/
    │   ├── editor.html.twig              # Editor shell
    │   └── editor/                       # Menu bar, sidebar, tools & property panels
    └── assets/
        ├── models/                       # Global asset library (catalog.json, .webp.glb, procedural/ & hq/ sources)
        ├── Controller/
        │   ├── scene_editor_controller.js
        │   └── Editor/
        │       ├── SceneEditor.js        # Core orchestrator
        │       ├── Assets/               # Asset catalog, manifest, lazy GLB loader & shared resources
        │       ├── Data/                 # Constants, undo/redo history, scene state, groups & validation
        │       ├── Scenes/               # Base scene setup
        │       ├── Procedural/           # Procedural 3D models (WaypointPin & TreeA WebGL reconstruction)
        │       ├── World/                # Lighting, props, scatter, billboard & MarkerWorld
        │       ├── Terrain/              # Terrain mesh & procedural modifiers
        │       ├── Viewport/             # WebGL renderer, visibility/lock & selection/hover outlines
        │       ├── Controls/             # Orbit, WASD/QE keyboard, placement & terrain drag-to-move
        │       ├── Panels/               # Camera, object, material, marker & terrain UI
        │       ├── UI/                   # Menu bar, layer tree sidebar, workspaces & Asset Browser
        │       ├── Files/                # Local snapshots & zero-dependency ZIP exporter
        │       └── Templates/            # Empty & Waldweg scene templates
        └── scss/                         # Editor theme & component styles
```

---

## Attributions

### 3D Models — Creative Commons Attribution 4.0 ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))

- [TreeA](https://skfb.ly/6QWJM) by **BotondBencsik**
- [Granite stone brown 02](https://skfb.ly/688pC) by **3dhdscan**
- [Grass](https://skfb.ly/6TQw7) by **Fred Drabble**
- [A Welcoming Sign](https://skfb.ly/6SN7B) by **Raneman**

*Changes made: model textures were compressed to WebP (`.webp.glb`), geometries were rescaled and positioned for real-time web rendering, and `TreeA` is additionally provided as a procedural curve-and-instance reconstruction (`procedural/treea/`) using WebP textures and compressed parameters.*

### Public Domain Assets ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/))

- [Grass Medium 01](https://polyhaven.com/a/grass_medium_01) by **Rico Cilliers** and **Rob Tuytel** (Poly Haven — repacked with crossed ground-cover cards and WebP alpha atlas in `meadow-grass.webp.glb`)
- [Forest Ground 01](https://polyhaven.com/a/forrest_ground_01) by **Rob Tuytel** (Poly Haven)
