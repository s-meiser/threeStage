<p align="center">
  <img src="docs/threestage-logo.svg" alt="ThreeStage — Your World. Your Stage." width="340" />
</p>

<p align="center">
  <strong>ThreeStage: A browser-based 3D scene, terrain &amp; game editor built from scratch on Three.js (WebGPU / WebGL2).</strong>
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#workspaces">Workspaces</a> ·
  <a href="#screenshots--ui-tour">Screenshots</a> ·
  <a href="docs/GUIDE.md">User Guide (DE)</a> ·
  <a href="docs/SCRIPTING.md">Scripting Guide (DE)</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#attributions">Attributions</a> ·
  <a href="#license">License</a>
</p>

<p align="center">
  <img src="docs/layout-workspace.png" alt="ThreeStage Layout Workspace — Scene Outliner, PBR Waldweg &amp; Object Inspector" width="100%" />
</p>

**ThreeStage** is a self-hosted, web-native 3D scene, terrain, and game editor powered by **Three.js (WebGPU + WebGL2 fallback)**, **Stimulus**, **Webpack Encore**, and **Symfony 8.1**. It combines a familiar desktop-grade dark studio UI—multi-scene project management, hierarchical layer outliner, 3D PBR terrain splat painting, live transform/material/wind inspectors, and an inline **Runtime-Player**—with a clean modular JSON document format and **1-click export** to **Android (`.apk`)**, **Offline-PWA (`.zip`)**, **iOS (Xcode `.zip`)**, and reusable `.zip` scene templates.

---

## Highlights

- **Familiar Studio Workflow** — Dedicated **Layout**, **Modeling**, **Scripting**, **Animation**, and inline **Runtime-Player** workspaces with a hierarchical layer outliner, custom groups & subgroups, drag-and-drop reordering, visibility & viewport lock toggles (with inheritance), undo/redo (`Ctrl+Z` / `Ctrl+Y`), and real-time property inspectors.
- **After-Effects-Style Animation Workspace (`Animation`)** — Docked, resizable keyframe timeline below the live 3D viewport with multi-clip support, Play/Pause (`Space`), Loop, Autoplay, FPS (`24/30/60`), draggable diamond keyframes (`K`), and **Linear / Ease In / Ease Out / Ease In-Out / Cubic Bezier (with curve preview) / Step** interpolation for **Objects** (Position, Rotation, Scale, Visibility), **Camera** (Position, Target, FOV), **Lights** (Intensity, Visibility), and **Global Wind** (Strength) — exported as `Scenes/animation.json` and played live in `ThreeStagePlayer` & native APKs.
- **JavaScript Scripting Workspace & In-Game HUD API (`Scripting`)** — Side-by-side dark code editor with line numbers, live syntax highlighting, multi-script management, target binding (`Scene` or 3D object/marker), game snippets (including a ready-to-run **Nova Celestial 4X-HUD Demo**), live console, and non-destructive **`Testen` (`Ctrl+Enter`)** mode. Lifecycle hooks (`onStart`, `onUpdate`, `onClick`, `onStop`) control objects, camera, wind, `playAnimation()`, `switchScene()`, and a lightweight safe-area-aware **`ctx.ui`** HUD overlay API (`bar`, `button`, `card`, `toast`) that runs directly in the **Runtime-Player**, Offline-PWAs, and Android APKs.
- **Multi-Scene Projects & Terrain-Free Space Worlds** — Manage multiple independent scenes inside one project (`project.json`) via the **`Projekt`** sidebar tab (create, rename, duplicate, delete, set start scene, and wire declarative `Szene wechseln` click interactions). Includes the terrain-free **`Weltraum (Ohne Terrain)`** template with a camera-locked GPU starfield (`SpaceBackdrop`), modulable layered 3D nebula clouds (`NebulaCloud`) with GPU UV drift & per-layer counter-rotation, and a procedural **`Sonnensystem`** asset (`StarSystem`).
- **External Game Project Bridge (`Datei → Externes Projekt verbinden…`)** — Adobe-Dynamic-Link-/Godot-style bridge to connect local game repositories (e.g. `nova-celestial`) directly from disk: save ThreeStage scenes into `<project>/scenes/project.json`, develop complex game logic, AI opponents & HUDs in your IDE under `<project>/src/`, test live inside the **`Runtime-Player`** with zero browser cache, and automatically bundle `src/` + `assets/` into Offline-PWAs & 1-click Android APKs.
- **WebGPU / WebGL2 TSL PBR Terrain & 3D Splat-Painting Brush** — Powered by Three.js `WebGPURenderer` (with automatic WebGL2 fallback) and custom TSL shaders: switch any terrain between global 3-layer PBR material templates (`Waldboden & Pfad (PBR)` and `Neutral / Mal-Leinwand (PBR)`) with height-blending, rotated anti-tiling, and live inspector tuning. Paint PBR layers (`Waldweg`, `Waldboden`, `Herbstlaub`) or softly erase back to neutral ground (`Neutral / Radieren`) directly in 3D via the **Terrain Brush (`B`)** with persistent splat-map saving, `Ctrl+Z`/`Ctrl+Y` undo/redo, sculpted non-destructive Gaussian hills/valleys, and instanced scatter systems.
- **Photoshop-Style 3D Brush Ring, Live Placement Bounding Box & `Shift / Alt + Right-Click` Gesture** — Preview brush radius & feathered hardness cores conformed directly to sloped terrain and inspect 1:1 normalized 3D bounding-box + footprint previews before placing models, procedural grass, or waypoints. Hold **`Shift + Right-Click`** (Linux/Ubuntu-safe) or **`Alt + Right-Click`** and drag horizontally for **Radius / Scale** and vertically for **Hardness / Strength** directly on the canvas.
- **Global Asset Browser, Procedural Models & Terrain-Conforming Grass** — Browse categorized, searchable `.glb` and procedural 3D assets (`Basis`, `Natur`, `Objekte`, `Weltraum`: 3D waypoint pins, lightweight `TreeA` curve-and-leaf reconstruction, botanical procedural grass blades/patches/HQ presets that conform automatically to slopes, 3D nebula clouds, and procedural star systems) with lazy loading and shared resource caching.
- **GPU Wind Force-Field & Per-Object Wind Physics** — Configure scene-wide or localized spherical wind (`Layout → Szene → Wind`: strength, speed, direction, turbulence, origin XYZ, and radius) and opt any model, mesh, or scatter grass group into wind animation via `Wind / Physik → Empfängt Wind` with per-object influence multipliers (0 % idle CPU when wind is disabled).
- **Standalone Runtime-Player & Web Component (`<three-stage>`)** — Lightweight, editor-free ES6 runtime (`app/assets/Player/ThreeStagePlayer.js` & `<three-stage src="...">`) with touch camera controls, declarative hotspot interactions (`section`, `url`, `scene`, `event`), and automatic WebGL2 mobile fallback. Preview live inside the editor via the **`Runtime-Player`** tab, open directly at `/player`, or embed in external sites (see [`examples/`](examples/README.md)).
- **1-Click App / Game Export (Android `.apk`, Offline-PWA, iOS Xcode) & Dual-Quality ZIPs** — Open **`Datei → Exportieren → App / Spiel exportieren…`** to build a pure chrome-free fullscreen **Android `.apk`** in the background via the internal Docker `app-builder` worker, download an instant **Offline-PWA `.zip`** (with `manifest.webmanifest`, icons & Service Worker for Android/iOS flight mode), or package a synced **iOS Xcode project (`.zip`)** for macOS / GitHub Actions. Also exports modular **Web ZIP** and full-resolution **HQ Archive ZIP** templates alongside instant `localStorage` snapshots.
- **Safe Hand Navigation & Interactive Digital Keyboard** — Hold **`Space`** (or toggle **Hand** via `H` and return to **Select** via `V`) to orbit and pan freely without accidentally grabbing unlocked Modeling objects, and open **`Hilfe → Tastaturbefehle`** for a live dark QWERTZ keyboard overlay with highlighted shortcuts and mouse controls.
- **Clean ES6 Class Architecture** — Every editor and runtime subsystem (viewport, controls, terrain, panels, project session, serialization, template loading, and standalone player) is implemented as a focused ES6 class with centralized constants.

---

## Workspaces

<p align="center">
  <img src="docs/modeling-workspace.png" alt="ThreeStage Modeling Workspace — Terrain Brush Tool Options Bar, 3D Bounding-Box Selection &amp; Split Sidebar" width="100%" />
</p>

| Workspace | Purpose & Tools |
| :--- | :--- |
| **Layout** | Organize the full scene graph (`Lights`, `Landscape`, `Scatter`, `Models`, and custom user groups), toggle object/instance visibility and 3D viewport locks (inherited by child layers), reorder nodes via drag-and-drop, jump directly to waypoints (`#1 - Waypoint`), assign and tune global 3-layer PBR **Terrain Texture Templates** (`Neutral / Mal-Leinwand (PBR)` or `Waldboden & Pfad (PBR)`), configure per-object wind reception (`Wind / Physik`), tune camera, fog, sky, exposure, shadows & global/local **Wind**, and manage **multi-scene projects** in the **`Projekt`** tab. |
| **Modeling** | Split sidebar with a compact categorized scene overview (`Models`, `Waypoints`, `Terrain`, `Scatter`) on top and a pure context inspector below, plus a Photoshop-style **Tool Options Bar** under the menu bar (`Scale %`, `Variation ±%`, `Rotation` / `Random`, `Wind`, `Radius/Strength`, `Layer/Radius/Hardness/Strength`, and `Multi-Stamp` mode). Switch safely between **Hand** (`Space`/`H`), **Select** (`V`), and **Terrain Brush** (`B`), paint PBR terrain layers or erase on the neutral canvas with terrain-conforming 3D brush rings, preview 1:1 3D placement bounding boxes, adjust size & hardness live with **`Shift / Alt + Right-Click` drag**, sculpt the ground with the **Terrain** tool, drag objects smoothly across terrain or Y=0 space planes, and configure declarative click interactions (`section`, `url`, `scene`, `event`). |
| **Scripting** | Resizable side-by-side JavaScript IDE with syntax highlighting, multi-script & target binding (`Scene` or 3D object/marker), built-in game snippets, live console & API quick-reference, and a non-destructive **Test-Run (`Ctrl+Enter`)** mode with automatic scene restore. Drives `onStart`, `onUpdate`, `onClick`, `playAnimation()`, `switchScene()`, and the **`ctx.ui`** game HUD overlay (`bar`, `button`, `card`, `toast`) across Editor, Runtime-Player, PWA, and Android APK. |
| **Animation** | Resizable After-Effects-style bottom timeline with multi-clip selector, Play/Pause (`Space`), Loop, Autoplay, FPS (`24/30/60`), timeline zoom, interactive scrubber, draggable keyframes (`K`), and per-keyframe easing (**Linear**, **Ease In/Out**, **Cubic Bezier**, **Step**) for objects, camera, lights, and global wind (`Scenes/animation.json`). |
| **Runtime-Player** | Live inline preview of the active project inside the standalone **`ThreeStagePlayer`** runtime (pausing the editor renderer to save GPU load), running keyframe animations and gameplay scripts + `ctx.ui` HUDs with renderer badge (`WEBGPU` / `WEBGL`), scene selector, **Reload**, and **Open in New Tab** (`/player?temp=1`). |

---

## Screenshots & UI Tour

> Looking for step-by-step instructions, all keyboard shortcuts, and export workflows? See the full German handbook in **[docs/GUIDE.md](docs/GUIDE.md)**.

### Animation Timeline & Scripting Studio (`ctx.ui` HUD)

| Animation Workspace (After-Effects Timeline) | Scripting Workspace & Live `ctx.ui` Game HUD |
| :---: | :---: |
| <img src="docs/screenshots/animation-workspace.png" alt="ThreeStage Animation Workspace with bottom keyframe timeline, tracks for camera/object/light/wind, and keyframe inspector" width="100%" /> | <img src="docs/screenshots/scripting-workspace.png" alt="ThreeStage Scripting Workspace running the Nova Celestial 4X-HUD demo live over the 3D Space Nebula viewport" width="100%" /> |
| Keyframe timeline for **Camera**, **Objects**, **Lights** & **Wind** with draggable diamonds, Cubic Bezier curves, Loop & Autoplay (`Scenes/animation.json`). | Side-by-side JS IDE with syntax highlighting, live console, and interactive **`ctx.ui`** HUD bars, cards & turn controls running directly over WebGPU (`Scenes/scripts.json`). |

### Space Worlds, Multi-Scene Projects, Runtime-Player & 1-Click App Export

| Space Template & Multi-Scene Project Panel | Inline Standalone Runtime-Player |
| :---: | :---: |
| <img src="docs/screenshots/space-workspace.png" alt="ThreeStage Space Template with GPU starfield, 3D nebula clouds, and Projekt &amp; Szenen sidebar" width="100%" /> | <img src="docs/screenshots/runtime-player.png" alt="ThreeStage inline Runtime-Player tab running the Waldweg scene on WebGPU" width="100%" /> |
| Terrain-free **Space** scene (`SpaceBackdrop` + layered 3D `NebulaCloud`) alongside the **`Projekt & Szenen`** multi-scene manager. | Standalone **`Runtime-Player`** workspace rendering the active project live on WebGPU/WebGL2 with zero editor chrome. |

<p align="center">
  <img src="docs/screenshots/app-export-dialog.png" alt="ThreeStage 1-Click App / Game Export dialog for Android APK, Offline-PWA, and iOS Xcode" width="660" />
  <br />
  <em><strong>1-Click App / Game Export (<code>Datei → Exportieren → App / Spiel exportieren…</code>):</strong> Build installable chrome-free Android <code>.apk</code> packages via the background Docker worker, download instant Offline-PWA <code>.zip</code> bundles, or package synced iOS Xcode projects.</em>
</p>

### Modeling Tools, Inspector & Export

| Modeling Toolbar & Cube+ Menu | Split Modeling Inspector | File & Export Menu |
| :---: | :---: | :---: |
| <img src="docs/screenshots/modeling-tools-menu.png" alt="Modeling Toolbar with Hand, Select, Cube+ categorized menu, and Terrain button" height="360" /> | <img src="docs/screenshots/modeling-properties.png" alt="Split Modeling Sidebar showing scene overview and Transform, Interaction, and Wind controls" height="360" /> | <img src="docs/screenshots/file-export-menu.png" alt="File menu with Runtime-Player launch, 1-click App/Game export, Web ZIP, and HQ Archive ZIP options" height="360" /> |
| **Hand**, **Select**, categorized **Cube+** (`Basis`, `Natur`, `Objekte`, `Weltraum`, `Asset-Browser`), **Terrain** sculpting & **Brush (`B`)**. | Compact categorized overview on top; context inspector below with **Transform**, **Interaction** & **Wind / Physics**. | Load templates, launch in **Runtime-Player**, run **1-Click App / Game Export**, or export **Web ZIP** / **HQ Archive ZIP**. |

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

Clone the repository, create your local `.env` file, and start the **PHP 8.5-FPM**, **Nginx**, and internal **`app-builder`** (Android SDK 35 + Capacitor 7) stack from the project root:

```bash
git clone https://github.com/s-meiser/threeStage.git
cd threeStage
cp app/.env.example app/.env
docker compose --env-file ./app/.env up -d --build
```

- **Editor:** **`http://localhost:5547/`** *(configurable via `HTTP_PORT`)*
- **Standalone Runtime-Player:** **`http://localhost:5547/player`**
- **1-Click APK / App Builder:** automatically active inside the Editor under **`Datei → Exportieren → App / Spiel exportieren…`** (no Android Studio required on the host).
- **External Project Bridge (optional):** Set `THREESTAGE_PROJECTS_HOST_DIR=..` (plus `HOST_UID`/`HOST_GID`) in `app/.env` to connect sibling game folders directly via **`Datei → Externes Projekt verbinden…`**.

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

ThreeStage separates server delivery (Symfony + Twig + Encore), the client-side ES6 editor & standalone runtime player, and the isolated mobile build worker:

```text
ThreeStage/
├── compose.yaml                          # PHP-FPM, Nginx (port 5547) & internal app-builder worker
├── Dockerfile                            # PHP 8.5-FPM Alpine image (128 MB upload limit)
├── .github/workflows/build-mobile.yml    # CI workflow for Android APK & macOS iOS builds
├── docs/                                 # Branding, screenshots, ROADMAP.md, GUIDE.md & SCRIPTING.md
├── examples/                             # Standalone Runtime-Player embed demos (basic & hotspots)
├── native/                               # Capacitor 7 mobile export CLI & internal Docker builder
│   ├── Dockerfile.builder                # Background builder image (JDK 21, Node 22, Android SDK 35)
│   ├── builder-server.mjs                # Internal HTTP build job queue (port 8090)
│   ├── Dockerfile.android                # Standalone CLI APK build container
│   └── build-app.mjs                     # CLI packaging for Android (.apk) & iOS (.xcodeproj)
└── app/
    ├── src/Controller/
    │   ├── EditorController.php          # Editor (/), Player (/player) & HQ model streaming
    │   ├── AppExportController.php       # Async build proxy (/editor/export/app/*)
    │   └── ProjectBridgeController.php   # Local external game folder Bridge (/editor/bridge/*)
    ├── templates/
    │   ├── editor.html.twig              # Editor shell
    │   ├── player.html.twig              # Standalone Runtime-Player page (/player)
    │   └── editor/                       # Menu bar, sidebar, tools, panels, timeline, scripting, bridge & export dialogs
    └── assets/
        ├── player-runtime.js             # Dedicated Encore entry for standalone runtime exports
        ├── materials/terrain/            # Global PBR terrain templates (catalog.json, neutral-pbr, waldweg-pbr)
        ├── models/                       # Global asset library (catalog.json, .webp.glb, procedural/ & hq/)
        ├── Player/                       # Standalone runtime (ThreeStagePlayer, <three-stage>, InteractionController)
        ├── Controller/
        │   ├── scene_editor_controller.js
        │   └── Editor/
        │       ├── SceneEditor.js        # Core orchestrator
        │       ├── Animation/            # AnimationStore & AnimationEvaluator (Linear/Ease/Cubic-Bezier/Step)
        │       ├── Assets/               # Asset catalog, manifest, SceneModelStore & shared resources
        │       ├── Data/                 # Constants, ProjectSession, ProjectWorkspace, ProjectBridgeClient, history, state & groups
        │       ├── Scenes/               # Base scene setup (terrain & terrain-free space scenes)
        │       ├── Scripting/            # ScriptStore, ScriptRuntime (lifecycle & ctx API) & ScriptHudOverlay (ctx.ui)
        │       ├── Procedural/           # WaypointPin, TreeA, MeadowGrass/HighQualityGrass, NebulaCloud & StarSystem
        │       ├── World/                # Lighting, WindSystem, SpaceBackdrop, props, scatter & MarkerWorld
        │       ├── Terrain/              # Terrain mesh, PbrTerrainMaterial (TSL), TerrainPicker, TerrainBrush & modifiers
        │       ├── Viewport/             # WebGPURenderer/WebGL2, PlacementPreview (3D rings & boxes), visibility & outlines
        │       ├── Controls/             # Orbit, WASD/QE, placement, BrushInteraction & ObjectDragController
        │       ├── Panels/               # Camera, object, material, marker, ScenePropertiesPanel, ProjectPanel & terrain UI
        │       ├── UI/                   # Menu bar, AppExportDialog, ProjectBridgeDialog, AnimationWorkspace, ScriptingWorkspace, RuntimePlayerWorkspace, PlacementOptionsBar, KeyboardOverlay & Asset Browser
        │       ├── Files/                # Local snapshots, TemplateExporter & WebAppBundleBuilder (Offline-PWA)
        │       └── Templates/            # Empty, Space & Waldweg scene templates
        └── scss/                         # Editor & Runtime-Player theme styles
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
