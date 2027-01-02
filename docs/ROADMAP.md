# ThreeStage — Ideen & Roadmap

Sammlung geplanter Erweiterungen und langfristiger Produktideen für **ThreeStage**.

---

## 1. Export & Weiterverwendung

### 1.1 Kompletter Szenen-GLB-Export (für Blender / Godot / Unity)
- Export der gesamten aktiven Szene (Terrain inkl. Höhenfeld/Gauß-Hügeln + alle platzierten, transformierten GLB-Modelle) als **eine einzige `.glb`-Datei**.
- Ziel: Schnelles Level-/Szene-Prototyping im Browser mit direktem 1-Klick-Import in Blender, Godot oder Unity.

### 1.2 Standalone Runtime-Player (`Player/` & `examples/`) ✅
- [x] Leichtgewichtige, eigenständige ES6-Runtime (`app/assets/Player/ThreeStagePlayer.js` & Web Component `<three-stage src="...">` in `ThreeStageElement.js`, eigener Encore-Entry `player` via `player-runtime.js`), ohne Editor-UI und ohne Symfony-/Bootstrap-Abhängigkeit.
- [x] Lädt sowohl Multi-Szenen-Exporte (`project.json`) als auch Einzel-Szenen (`template.json`), eingebaute Vorlagen und temporäre Editor-Projekte (`?temp=1` über `PlayerManifestLoader.js`) inkl.:
  - optionalem prozeduralem Just-in-Time-Terrain (`terrain.json` + `terrainOperations.json` + PBR-Splat-Map, sowie terrainfreie Weltraum-Szenen mit `SpaceBackdrop` & `NebulaCloud`),
  - 3D-Wegmarken (`MarkerWorld`, inkl. `badge`, `billboard`, `setScrollProgress()`-Fade-Hook),
  - einheitlichem `InteractionController` (`section`, `url`, `scene`, `event` → cancelbares `threestage:interact` + Hover-Tooltip), Touch-Steuerung mit konfigurierbaren Kamera-Grenzen (`minDistance`, `maxDistance`, `maxPolarAngle`) und automatischem WebGL2-Fallback für Mobile/iOS.
- [x] Direkt im Browser testbar über die neue Route `/player`, den neuen Editor-Tab **`Runtime-Player`** (Inline-Vorschau direkt im Viewport mit pausiertem Editor-Renderer) sowie **Datei → Im Player testen** (neues Tab), ergänzt durch Minimal-Beispiele unter `examples/basic-embed/`, `examples/interactive-hotspots/` und `examples/README.md`.

### 1.3 Zero-Code Web-Demo & Offline-PWA im ZIP ✅
- [x] Neue Export-Option **Datei → Exportieren → Als Web-App / Offline-PWA (ZIP)** (`WebAppBundleBuilder.js` + `TemplateExporter.js`).
- [x] Packt fertige `index.html`, die gebauten `player`-Runtime-Chunks (mit relativem `publicPath`-Patch für Domain-Root, Unterordner und Capacitor WebView), `manifest.webmanifest`, generierte PNG/SVG-App-Icons sowie einen Pre-Cache-Service-Worker (`sw.js`) direkt ins ZIP — sofort lauffähig auf Webspace, GitHub Pages oder im Flugmodus auf iOS/Android.

### 1.4 ZIP-Vorlagen direkt im Editor importieren (`Datei → ZIP importieren`)
- Import eines zuvor exportierten ThreeStage-ZIP-Archivs direkt im Browser, ohne manuelles Entpacken und Registrieren in `TemplateRegistry.js`.

### 1.5 Nativer App- & Spiel-Export (`.apk`, `.ipa`, `.deb`, `.exe`, PWA) *(Mobile & PWA ✅, Desktop offen)*
- [x] **Offline-PWA (iOS & Android):** Direkt über **Datei → Exportieren → Als Web-App / Offline-PWA (ZIP)** (`manifest.webmanifest`, `sw.js`, App-Icons, Safe-Area-Support, WebGPU + WebGL2-Fallback).
- [x] **Android (`.apk`) & iOS (`.xcodeproj` / CI):** 1-Klick-Export-Dialog direkt im Editor (**Datei → Exportieren → App / Spiel exportieren…** mit Zielplattform-Auswahl, App-Name, App-ID & Live-Fortschritt), angetrieben durch den internen Docker-Service `app-builder` (`native/Dockerfile.builder`, `native/builder-server.mjs`, `AppExportController.php` — ohne Docker-Socket im PHP-Container), plus CLI `native/build-app.mjs` und GitHub-Actions-Workflow `.github/workflows/build-mobile.yml`.
- [ ] **Desktop (`.exe`/`.msi`, `.deb`/`.AppImage`):** Optionales Packaging desselben `native/www/`-Bundles über **Tauri** oder **Electron** (inkl. perspektivischer Erweiterung um Audio & Physik).

---

## 2. Modeling, Assets & Editor-Workflow

### 2.1 Asset-Browser-Thumbnails
- Echte Vorschaubilder (statische `.webp`/`.png` über das bereits vorgesehene `thumbnail`-Feld in `app/assets/models/catalog.json` oder automatisch vorgerenderte Mini-Previews) anstelle der aktuellen Font-Awesome-Platzhalter-Icons.

### 2.2 Prozedurale Grundformen & Modeling-Objekte
- Parametrische Basis-Geometrien (Würfel, Ebene, Zylinder, Kugel, Lichter, einfache Architektur-/Deko-Elemente), die wie Wegmarken und Terrain als leichtgewichtiges JSON statt als schwere GLB-Dateien gespeichert und gerendert werden.

### 2.3 Kamera-Pfad / Keyframe-Editor (`cameraPath.json`)
- Visuelles Anlegen und Bearbeiten von Kamera-Stationen/Splines direkt im Editor für Scroll-Storytelling-Websites (exportierbar ins Template-ZIP für den `ThreeStagePlayer`).

### 2.4 Script-Editor Workspace ✅
- [x] Freigeschalteter **Scripting**-Workspace (`ScriptingWorkspace.js`, `scripting_workspace.html.twig`) direkt neben dem 3D-Viewport mit Multi-Skript-Verwaltung, Zielbindung (`Aktive Szene` oder konkretes 3D-Objekt/Gruppe/Wegmarke), fertigen Game-Vorlagen (inkl. *Objekt drehen*, *Klick → Animation & Szene*, *Nova Celestial: 4X-HUD & Infokarte*), Zeilennummern, Echtzeit-JS-Syntax-Highlighting, Live-Konsole & API-Kurzreferenz sowie nicht-destruktivem **Testen**-Modus (`Strg+Enter`) mit automatischem Szenen-Reset beim Stoppen.
- [x] Gemeinsame Scripting- & HUD-Runtime (`ScriptStore.js`, `ScriptRuntime.js`, `ScriptHudOverlay.js`): Lifecycle-Hooks `onStart(ctx)`, `onUpdate(ctx, dt)`, `onClick(ctx, hit)` und `onStop(ctx)` mit sicherer API (`ctx.getObject`, `ctx.listObjects`, `ctx.setCameraPose`, `ctx.setWind`, `ctx.playAnimation`/`pauseAnimation`/`stopAnimation`, `ctx.switchScene`) sowie leichtgewichtiger In-Game-HUD-API **`ctx.ui`** (`bar`, `button`, `card`, `toast`, `mount`, Safe-Area-tauglich).
- [x] Persistenz im Temporärspeicher & Undo/Redo, Export/Import als `Scenes/scripts.json` sowie automatische Ausführung im **Standalone Runtime-Player** (`ThreeStagePlayer.js` + `InteractionController.js`), in Offline-PWAs und in nativen Android-APKs.

### 2.5 Terrain-Pinsel-Werkzeug (Splat-Painting auf der Ground-Fläche) ✅
- [x] Direktes Aufmalen der PBR-Terrain-Layer (*Waldweg (Steinig)*, *Waldboden (Moos)*, *Herbstlaub*) sowie weiches Ausradieren (*Neutral / Radieren*) direkt auf die 512×512-Splat-Maske per 3D-Pinsel im Viewport (`B` oder Pinsel-Button).
- [x] Einstellbare Pinselparameter in der Werkzeug-Optionsleiste (**Layer**, **Radius**, **Härte/Weichheit**, **Stärke**) inklusive `Strg+Z`/`Strg+Y`-Undo/Redo, stufenloser Photoshop-Geste (`Alt + Rechtsklick ziehen`) und globalem **`Neutral / Mal-Leinwand (PBR)`**-Template samt Hinweis-Redirect + CSS-Spotlight-Fokus bei fehlendem PBR-Material.
- [x] *Follow-up umgesetzt:* Speichern & Laden individuell handbemalter `splatMap`-Masken sowie PBR-Preset-Einstellungen (Temporärspeicher, Projekt-JSON) und ZIP-Export (`Scenes/terrainMaterial.json` + `Terrain/splatMap.png`).

### 2.6 3D-Pinsel-Ring & Live-Platzierungs-Bounding-Box (Photoshop-Stil im 3D-Viewport) ✅
- [x] **3D-Pinselkreis (Terrain-Pinsel & Gauß-Hügel):** Konzentrischer, per Heightfield-Sampling direkt an Hangneigung und Kontur angeschmiegter 3D-Ring (Außenradius + innerer Härte-Kern + Mittelpunkt) mit Live-Anpassung per `Shift / Alt + Rechtsklick ziehen`.
- [x] **Live-Objekt-Vorschau beim Platzieren:** Beim Bewegen der Maus über das Terrain im Platzierungsmodus erscheint bereits vor dem Klick eine 1:1 normalisierte 3D-Wireframe-Bounding-Box samt Gelände-Footprint-Ring (live gekoppelt an `Größe %`, `Drehung` und `Shift / Alt + Rechtsklick ziehen`).
- [x] *OS-/Shortcut-Fix umgesetzt:* Plattformübergreifende Unterstützung für **`Shift + Rechtsklick ziehen`** (Linux-/Ubuntu-sicher ohne WM-Abfangen) zusätzlich zu **`Alt + Rechtsklick ziehen`**, inkl. vereinheitlichter Hinweistexte (`PlacementControls.js`, `BrushInteraction.js`, `KeyboardOverlay.js`, `tool_options_bar.html.twig`, `keyboard_shortcuts.html.twig`).

### 2.7 Hochwertigere Streusteine & PBR-Felsen mit Mikro-Texturtiefe
- Überarbeitung der prozeduralen/instanziierten **Streusteine** (`scatter-stone`), die im Vergleich zum neuen 2K-PBR-Waldboden zu simpel/plump wirken – Ersatz durch realistischere, detailreiche Stein-Varianten (z. B. mehrteilige Poly-Haven-Rocks oder prozedurale Felsen mit echten PBR-Normal-/Roughness-Maps).
- Aufwertung der **großen Felsen** (`granite_stone_brown_scale_10.webp.glb`) für deutlich mehr Mikro-Texturtiefe (z. B. gekachelter TSL-Triplanar-Detail-Normal-/Roughness-Overlay, Moos-Blending auf Oberseiten über `normalWorld.y` oder höher aufgelöste PBR-Fels-Assets).

### 2.8 Animation-Workspace im After-Effects-Stil (Timeline, Ebenen & Keyframes) ✅
- [x] Ausbau des **Animation**-Workspaces (`AnimationWorkspace.js`, `animation_timeline.html.twig`) mit unterer, größenverstellbarer **Zeitleiste (Timeline)** nach Adobe-After-Effects-Vorbild:
  - Zeitsteuerung mit Scrubber/Playhead, Play/Pause (`Leertaste`), Stop, Loop, Autoplay-Flag, Dauer & FPS (`24/30/60`), Timeline-Zoom sowie Multi-Clip-Unterstützung (`Hauptanimation` + benannte Clips).
  - Spuren- & Keyframe-Editor (`AnimationStore.js` + `AnimationEvaluator.js`) für **Szenenobjekte** (Position, Drehung, Skalierung, Sichtbarkeit), **Kamera** (Position, Blickziel, FOV), **Lichter** (Intensität, Sichtbarkeit) und **Wind** (Windstärke), inkl. Drag-&-Drop-Keyframes, `K`-Shortcut und Keyframe-Inspektor.
  - Interpolation/Easing pro Keyframe (**Linear**, **Ease In**, **Ease Out**, **Ease In/Out**, **Cubic Bezier** mit P1/P2 & Kurvenvorschau, **Step**), Persistenz im Temporärspeicher & Undo/Redo, Export als `Scenes/animation.json` sowie Live-Wiedergabe & Public-API (`playAnimation()`, `pauseAnimation()`, `stopAnimation()`, `setAnimationTime()`) im `ThreeStagePlayer`.

### 2.9 Import eigener Texturen & GLB-Modelle im Editor
- **GLB-/glTF-Modell-Import:** Eigene `.glb`-Dateien direkt per Datei-Dialog oder Drag & Drop in den Editor/Asset-Browser laden, sofort auf dem Terrain platzieren und beim Projekt-/Template-ZIP-Export automatisch mitbündeln.
- **Eigene Texturen & PBR-Layer:** Import eigener Bilddateien (`.webp`, `.png`, `.jpg`) bzw. kompletter PBR-Sets (Albedo, Normal, Roughness/Height/AO) für Objekte und eigene Terrain-Pinsel-Layer, ohne Dateien manuell in `app/assets/` und `catalog.json` registrieren zu müssen.

### 2.10 Projektplanung & Multi-Szenen-Verwaltung (Game-Editor-Architektur) ✅
- [x] **Projekt-Verwaltung & Manifest (`project.json` / `ProjectWorkspace.js`):** Anlegen, Umbenennen, Duplizieren, Löschen und Startszene-Markierung im neuen Sidebar-Tab **`Projekt`** inkl. Projekt-/Szenen-Chip in der Menüleiste.
- [x] **Multi-Szenen-Workflow & Szenenwechsel:** Ein Projekt umfasst mehrere unabhängige Szenen (z. B. *Galaxiekarte*, *Planeten-Ansicht*, *Hauptszene*) mit automatischem Zustandserhalt beim Wechseln sowie deklarativer Objekt-Interaktion **`Szene wechseln`** (`action: 'scene'`).
- [x] **Szenentyp „Weltraum (Ohne Terrain)“ (`terrainType: 'none'`):** Neue Vorlage `Space` mit kamera-gekoppeltem GPU-Sternenfeld (`SpaceBackdrop.js`), 4 flach unter `Y = 0` gestapelten, im Inspector frei modulierbaren 3D-Nebelwolken (`Procedural/SpaceCloud/NebulaCloud.js`) sowie optionalem `Sonnensystem (Prozedural)`-Asset (`Procedural/SpaceSystem/StarSystem.js`) im Asset-Browser (`Weltraum`), komplett ohne Terrain-Zwang (Platzierung & Dragging fallen sauber auf die Y=0-Ebene zurück).
- [x] **Multi-Szenen-Persistenz & ZIP-Export:** Vollständiges Speichern/Laden im Temporärspeicher (`localStorage`) & Projekt-JSON sowie Multi-Szenen-ZIP-Export (`project.json` + `Scenes/<id>/template.json` + gemeinsam genutzte `Models/`) als direkte Übergabe an den **Standalone Runtime-Player** (`1.2`).

### 2.11 Externes Spielprojekt verbinden („ThreeStage Project Bridge“)
- **Ziel (Adobe-Dynamic-Link- / Godot-Prinzip):** Einen lokalen Spiel-Projektordner (z. B. `/home/smeiser/htdocs/nova-celestial`) direkt in ThreeStage öffnen und live mit dem Editor verbinden, sodass komplexe Spiellogik, Computergegner-KI und UI sauber im eigenen Git-Repo/IDE gepflegt werden, während ThreeStage die visuelle 3D-Werkbank, den Runtime-Player und den 1-Klick-APK-Export liefert.
- **Umfang:**
  - Konfigurierbares Projekt-Verzeichnis im Docker-Stack + Symfony-Bridge-API (Lesen/Schreiben von Szenen & Ausliefern von Projekt-Assets/ES6-Modulen).
  - **Szenen direkt im Zielprojekt speichern:** `Datei → Speichern` schreibt Szenen-JSONs, Animationen und Splat-Maps direkt in `<projekt>/scenes/` statt nur in `localStorage`.
  - **Live-Test im `Runtime-Player`:** Der Inline-`Runtime-Player` lädt die visuellen ThreeStage-Szenen live zusammen mit dem externen ES6-Code (`<projekt>/src/main.js`, KI, UI-Module) und erlaubt sofortiges **Neu laden** nach Code-Änderungen in der IDE.
  - **1-Klick-App-/APK-Export aus dem verbundenen Projekt:** Verpackt automatisch alle Szenen, Projekt-GLBs und den externen Spielcode in die Offline-PWA / Android-`.apk` / iOS-Xcode-ZIP.

### 2.12 Sanfte Weltraum-Nebel-Bewegung (`NebulaCloud` Drift & Rotation)
- Optionale, sehr dezente Eigenbewegung für 3D-Nebelwolken direkt im `NebulaCloud`-Inspektor (z. B. langsame Rotation `0,1°–1,0°/s` pro Schicht gegenläufig und/oder sanfte Wind-/UV-Drift).
- Kostenfrei bei der Geometrie (0 zusätzliche Draw-Calls) und abgestimmt auf das adaptive 30-FPS-Idle-Cap im `ThreeStagePlayer`, damit Mobilgeräte kühl und akkuschonend bleiben.

---

## 3. Code-Qualität & Wartbarkeit

### 3.1 Aufteilung von `Data/Constants.js`
- Bei weiterem Wachstum Aufteilung der zentralen `Constants.js` in thematische Konstanten-Module (z. B. UI-Konstanten, 3D-/Szenen-Konstanten, Serialisierungs-/Format-Konstanten) inkl. passender Anpassung von `AGENTS.md`.

### 3.2 Zusätzliche GLB-Kompression für Web-Assets
- Optionale Meshopt-/Draco-Optimierung (z. B. via `gltf-transform`) für größere Web-Modelle wie `treea.webp.glb`, um die Ladezeiten auf Mobilfunk (4G/5G) weiter zu drücken.

### 3.3 Modularisierung großer Editor-Klassen (> 500 Zeilen) ✅
Thematische Aufteilung der stark angewachsenen Kernmodule in fokussierte Einzelklassen (unter Beibehaltung der 1-Klasse-pro-Datei-Konvention):
- [x] **`Controls/PlacementControls.js` (1.379 → 724 Zeilen):** Ausgelagert in `Terrain/TerrainPicker.js` (Heightfield-DDA-Raycasting & Picking), `Controls/BrushInteraction.js` (Pinselstrich-Batching & Shift/Alt-Größen-/Härte-Geste) und `Controls/ObjectDragController.js` (Objekt-/Marker-Drag).
- [x] **`UI/ModelingWorkspace.js` (1.038 → 734 Zeilen):** Ausgelagert in `UI/SelectionBreadcrumb.js` (Header & Pfad-Navigation) sowie `UI/ModelingOverview.js` (Modell-Liste, Selektion & Scene-Capabilities).
- [x] **`UI/Sidebar.js` (826 → 607 Zeilen):** Ausgelagert in `UI/LayerTreeDragDrop.js` (Ebenen-Drag-&-Drop) und `Panels/ScenePropertiesPanel.js` (`buildSections()`).
- [x] **`SceneEditor.js` (809 → 491 Zeilen):** Ausgelagert in `Data/ProjectSession.js` (Autosave, History-Orchestrierung, Projekt-Speichern/Öffnen/Exportieren & Splat-Map-Persistenz).
- [x] **`Scenes/EmptyScene.js` (648 → 521 Zeilen) & `Procedural/MeadowGrass/MeadowGrass.js` (629 → 490 Zeilen):** Modell-/Ressourcenverwaltung in `Assets/SceneModelStore.js` ausgelagert sowie Wind-Shader-Material in `Procedural/MeadowGrass/GrassWindMaterial.js` extrahiert (entkoppelt `HighQualityGrass.js` von `MeadowGrass.js`).

---

## 4. Rendering & GPU-Architektur

### 4.1 GPU-Compute-Simulationen (`WebGPURenderer` & TSL)
- Aufbauend auf dem umgestellten `WebGPURenderer` + TSL (`three/webgpu`, `three/tsl`) Nutzung von WebGPU Compute-Shadern für:
  - GPU-basiertes Frustum-Culling & LOD für sehr große, dichte Gras- und Vegetationsflächen,
  - GPU-Partikelsysteme (Regen, Schnee, fallendes Laub, Nebelschwaden),
  - erweiterte Wind-, Kollisions- und Physik-Simulationen direkt auf der GPU.

---

## 5. Branding & Repository-Positionierung

### 5.1 GitHub-Beschreibung & Topics aktualisieren
- Das Logo (**„Your World. Your Stage.“**) passt weiterhin unverändert zur Game-Editor-Vision.
- Die bisherige GitHub-Repository-Beschreibung (*„Web-based 3D scene & terrain editor built on Three.js.“*) ist zu eng geworden und sollte auf die erweiterte Ausrichtung (WebGPU 3D Scene & Game Editor, Multi-Szenen, Runtime-Player, 1-Klick Android-APK / PWA-Export, Animation & Scripting) aktualisiert werden — z. B.:
  - *„Web-based 3D scene & game editor built on Three.js (WebGPU) — with standalone runtime player and 1-click Android APK / PWA export.“*
