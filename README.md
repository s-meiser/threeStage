<p align="center">
  <img src="docs/threestage-logo.svg" alt="ThreeStage — Your World. Your Stage." width="340" />
</p>

<p align="center">
  <strong>ThreeStage: A browser-based 3D scene and terrain editor built from scratch on Three.js.</strong>
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#workspaces">Workspaces</a> ·
  <a href="#screenshots--ui-tour">Screenshots</a> ·
  <a href="docs/GUIDE.md">User Guide (DE)</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#attributions">Attributions</a> ·
  <a href="#license">License</a>
</p>

<p align="center">
  <img src="docs/layout-workspace.png" alt="ThreeStage Layout Workspace — Scene Outliner & Object Inspector" width="100%" />
</p>

**ThreeStage** is a self-hosted, web-native 3D scene and terrain editor powered by **Three.js**, **Stimulus**, **Webpack Encore**, and **Symfony 8.1**. It pairs a familiar desktop-grade dark UI—hierarchical layer management, live transform & material inspectors, bounding-box selection, and viewport camera controls—with a clean modular JSON document format and one-click `.zip` template packaging.

---

## Highlights

- **Familiar Studio Workflow** — Dedicated **Layout** and **Modeling** workspaces with a hierarchical layer outliner, custom groups & subgroups, drag-and-drop reordering, visibility & viewport lock toggles (with inheritance), undo/redo (`Ctrl+Z` / `Ctrl+Y`), and real-time property inspectors.
- **WebGPU / WebGL2 TSL PBR Terrain & 3D Splat-Painting Brush** — Powered by Three.js `WebGPURenderer` (with automatic WebGL2 fallback) and custom TSL shaders: switch any terrain between global 3-layer PBR material templates (`Waldboden & Pfad (PBR)` and `Neutral / Mal-Leinwand (PBR)`) with height-blending, rotated anti-tiling, and live inspector tuning. Paint PBR layers (`Waldweg`, `Waldboden`, `Herbstlaub`) or softly erase back to neutral ground (`Neutral / Radieren`) directly in 3D via the **Terrain Brush (`B`)** with `Ctrl+Z`/`Ctrl+Y` undo/redo, plus sculpted non-destructive Gaussian hills/valleys and instanced scatter systems.
- **Photoshop-Style 3D Brush Ring, Live Placement Bounding Box & `Alt + Right-Click` Gesture** — Preview brush radius & feathered hardness cores conformed directly to sloped terrain and inspect 1:1 normalized 3D bounding-box + footprint previews before placing models, procedural grass, or waypoints. Hold **`Alt + Right-Click`** and drag horizontally for **Radius / Scale** and vertically for **Hardness / Strength** directly on the canvas.
- **Global Asset Browser, Procedural Models & Terrain-Conforming Grass** — Browse categorized, searchable `.glb` and procedural 3D assets (3D waypoint pins, lightweight `TreeA` curve-and-leaf reconstruction, and botanical procedural grass blades, patches, and HQ meadow/lawn/wild presets that automatically conform to sloped terrain) from the Asset Browser or Cube+ add menu with lazy loading and shared resource caching.
- **GPU Wind Force-Field & Per-Object Wind Physics** — Configure scene-wide or localized spherical wind (`Layout → Szene → Wind`: strength, speed, direction, turbulence, origin XYZ, and radius) and opt any model, mesh, or scatter grass group into wind animation via `Wind / Physik → Empfängt Wind` with per-object influence multipliers (0 % idle CPU when wind is disabled).
- **Safe Hand Navigation & Interactive Digital Keyboard** — Hold **`Space`** (or toggle the **Hand** tool via icon/`H` and return to Select via `V`) to orbit and pan freely without accidentally grabbing unlocked Modeling objects, and open **`Hilfe → Tastaturbefehle`** for a live dark QWERTZ keyboard overlay with highlighted shortcuts and mouse controls.
- **Modular Scene Templates** — Boot into a clean wireframe `Empty` stage or load complete multi-asset worlds like `Waldweg` (`project.json`, `camera.json`, `environment.json`, `terrain.json`, `objects.json`, `markers.json`, `placements.json`, procedural `TreeA`, and shared `.glb` models).
- **Local Snapshots & Dual-Quality ZIP Export** — Save work-in-progress instantaneously to browser `localStorage` or export either a lightweight **Web ZIP** (procedural terrain JSONs + only used `.webp.glb` and `Procedural/` asset packages) or a full-resolution **HQ Archive ZIP** (uncompressed HQ `.glb` sources, `Procedural/` packages, and baked `terrain.glb`).
- **Clean ES6 Class Architecture** — Every editor subsystem (viewport, controls, terrain, panels, serialization, and template loading) is implemented as a standalone ES6 class with centralized configuration constants.

---

## Workspaces

<p align="center">
  <img src="docs/modeling-workspace.png" alt="ThreeStage Modeling Workspace — Tool Options Bar, Asset Browser, Bounding-Box Selection & Split Sidebar" width="100%" />
</p>

| Workspace | Purpose & Tools |
| :--- | :--- |
| **Layout** | Organize the full scene graph (`Lights`, `Landscape`, `Scatter`, `Models`, and custom user groups), toggle object/instance visibility and 3D viewport locks (inherited by child layers), reorder nodes via drag-and-drop, jump directly to waypoints (`#1 - Waypoint`), assign and tune global 3-layer PBR **Terrain Texture Templates** (`Neutral / Mal-Leinwand (PBR)` or `Waldboden & Pfad (PBR)`), configure per-object wind reception (`Wind / Physik`), and tune camera projection, fog, sky, exposure, shadow, and global/local **Wind** parameters. |
| **Modeling** | Split sidebar with a compact categorized scene overview (`Models`, `Waypoints`, `Terrain`, `Scatter`) on top and a pure context inspector below, plus a Photoshop-style **Tool Options Bar** under the menu bar (`Scale %`, `Variation ±%`, `Rotation` / `Random`, `Wind`, `Radius/Strength`, `Layer/Radius/Hardness/Strength`, and `Multi-Stamp` mode). Switch safely between **Hand** (`Space`/`H`), **Select** (`V`), and **Terrain Brush** (`B`), paint PBR terrain layers or erase on the neutral canvas with terrain-conforming 3D brush rings, preview 1:1 3D placement bounding boxes for models/grass/markers, adjust size & hardness live with **`Alt + Right-Click` drag**, sculpt the ground with the dedicated **Terrain tool button**, hover & select with distinct 3D bounding boxes, drag objects smoothly across the terrain, and configure declarative click interactions (`section`, `url`, `event`). |

---

## Screenshots & UI Tour

> Looking for step-by-step instructions, all keyboard shortcuts, and export workflows? See the full German handbook in **[docs/GUIDE.md](docs/GUIDE.md)**.

### Modeling Tools, Inspector & Export

| Modeling Toolbar & Cube+ Menu | Split Modeling Inspector | File & Dual-Quality ZIP Export |
| :---: | :---: | :---: |
| <img src="docs/screenshots/modeling-tools-menu.png" alt="Modeling Toolbar with Hand, Select, Cube+ categorized menu, and Terrain button" height="360" /> | <img src="docs/screenshots/modeling-properties.png" alt="Split Modeling Sidebar showing scene overview and Transform, Interaction, and Wind controls" height="360" /> | <img src="docs/screenshots/file-export-menu.png" alt="File menu with Web ZIP and HQ Archive ZIP export options" height="260" /> |
| **Hand**, **Select**, categorized **Cube+** (`Basis`, `Natur`, `Objekte`, `Asset-Browser`) & **Terrain** sculpting tool. | Compact categorized overview on top; context inspector below with **Transform**, **Interaction** & **Wind / Physics**. | Start clean or from templates, save locally, or export lightweight **Web ZIP** / full-resolution **HQ Archive ZIP**. |

### Layout Panels (Layers, Camera & Scene / Wind)

| Layer Outliner & Object Properties | Camera Controls | Scene Environment & Wind |
| :---: | :---: | :---: |
| <img src="docs/screenshots/layout-layers.png" alt="Layout Layers outliner with visibility eyes, lock icons, waypoints, and Terrain inspector" height="360" /> | <img src="docs/screenshots/layout-camera.png" alt="Camera panel with live sliders for position, target, and projection" height="360" /> | <img src="docs/screenshots/layout-scene-wind.png" alt="Scene panel with Fog, Background, Exposure, Shadows, and global/local Wind settings" height="360" /> |
| Full scene hierarchy with visibility eyes, inherited 3D viewport locks, waypoint jump buttons (`#1–#4`), and terrain geometry. | Real-time sliders and numeric fields for camera **Position**, orbit **Target**, **FOV**, aspect ratio, near/far planes & zoom. | Tune **Fog**, **Background**, **Exposure**, **Shadows**, and the global/localized **Wind** force-field (direction, speed, turbulence, origin & radius). |

### Asset Browser & Interactive Digital Keyboard

| Asset Browser & 3D Selection | Interactive QWERTZ Keyboard (`Hilfe → Tastaturbefehle`) |
| :---: | :---: |
| <img src="docs/screenshots/modeling-asset-browser.png" alt="Modeling Workspace with searchable Asset Browser and 3D bounding-box selection" width="100%" /> | <img src="docs/screenshots/keyboard-overlay.png" alt="Interactive dark digital QWERTZ keyboard overlay with highlighted shortcuts" width="100%" /> |
| Search and filter `.glb` and procedural assets (`Basis`, `Natur`, `Objekte`) with lazy loading and crisp 3D selection/hover bounding boxes. | Open from **`Hilfe → Tastaturbefehle`**: hover, click, or press any physical key to inspect shortcuts live alongside the mouse control reference. |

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
├── docs/                                 # Branding, screenshots, ROADMAP.md & GUIDE.md
└── app/
    ├── src/Controller/EditorController.php
    ├── templates/
    │   ├── editor.html.twig              # Editor shell
    │   └── editor/                       # Menu bar, sidebar, tools & property panels
    └── assets/
        ├── materials/terrain/            # Global PBR terrain texture templates (catalog.json, neutral-pbr.json, waldweg-pbr.json)
        ├── models/                       # Global asset library (catalog.json, .webp.glb, procedural/ & hq/ sources)
        ├── Controller/
        │   ├── scene_editor_controller.js
        │   └── Editor/
        │       ├── SceneEditor.js        # Core orchestrator
        │       ├── Assets/               # Asset catalog, manifest, lazy GLB loader & shared resources
        │       ├── Data/                 # Constants, undo/redo history, scene state, groups & validation
        │       ├── Scenes/               # Base scene setup
        │       ├── Procedural/           # Procedural 3D models (WaypointPin, TreeA & MeadowGrass / HighQualityGrass)
        │       ├── World/                # Lighting, WindSystem, props, scatter, billboard & MarkerWorld
        │       ├── Terrain/              # Terrain mesh, PbrTerrainMaterial (TSL), TerrainMaterialCatalog, TerrainBrush & modifiers
        │       ├── Viewport/             # WebGPURenderer/WebGL2, PlacementPreview (3D rings & boxes), visibility & outlines
        │       ├── Controls/             # Orbit, WASD/QE keyboard, placement, splat painting & Alt+RMB brush gesture
        │       ├── Panels/               # Camera, object, material, marker & terrain UI
        │       ├── UI/                   # Menu bar, PlacementOptionsBar, KeyboardOverlay, sidebar, workspaces & Asset Browser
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
- [Forest Ground 01](https://polyhaven.com/a/forrest_ground_01) by **Rob Tuytel** (Poly Haven — converted to 2K WebP PBR Albedo, Normal & packed Roughness/Height/AO maps)
- [Rocky Trail](https://polyhaven.com/a/rocky_trail) by **Rico Cilliers** (Poly Haven — converted to 2K WebP PBR Albedo, Normal & packed Roughness/Height/AO maps)
- [Forest Leaves 02](https://polyhaven.com/a/forest_leaves_02) by **Rob Tuytel** (Poly Haven — converted to 2K WebP PBR Albedo, Normal & packed Roughness/Height/AO maps)

---

## License

The ThreeStage source code is licensed under the **[MIT License](LICENSE)**.

Third-party 3D models and textures under `app/assets/models/` remain subject to their respective Creative Commons licenses ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)) listed under [Attributions](#attributions).
