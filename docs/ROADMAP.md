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

### 1.3 Zero-Code Web-Demo im ZIP (optional)
- Option beim Export, eine fertige `index.html` + gebündelte `player.js` direkt mit ins ZIP zu packen.
- Nutzer entpackt das ZIP auf Webspace / GitHub Pages / Netlify → sofort lauffähig ohne eigenen Code.

### 1.4 ZIP-Vorlagen direkt im Editor importieren (`Datei → ZIP importieren`)
- Import eines zuvor exportierten ThreeStage-ZIP-Archivs direkt im Browser, ohne manuelles Entpacken und Registrieren in `TemplateRegistry.js`.

### 1.5 Nativer App- & Spiel-Export (`.apk`, `.ipa`, `.deb`, `.exe`, PWA)
- Aufbauend auf dem **Standalone Runtime-Player** (1.2), der **Projekt- & Szenenverwaltung** (2.10), dem **Animation-Workspace** (2.8) und dem **Script-Editor** (2.4): Verpacken eines exportierten Web-Bundles als eigenständige, offline lauffähige Anwendung bzw. Spiel – komplett ohne Docker/PHP-Unterbau:
  - **Desktop (`.exe`/`.msi` für Windows, `.deb`/`.AppImage` für Ubuntu):** Packaging über **Tauri** oder **Electron**.
  - **Android (`.apk`/`.aab`):** Packaging über **Capacitor** oder **Tauri 2 Mobile** (WebView mit WebGL2/WebGPU).
  - **iOS (`.ipa` für iPhone/iPad):** Packaging aus derselben Web-Codebasis über **Capacitor** (oder Tauri 2 Mobile) via macOS/Xcode bzw. macOS-CI-Runner (z. B. GitHub Actions `macos-latest` für TestFlight / App Store), inkl. sauberem WebGL2-Fallback für ältere iOS-Versionen.
  - **Offline-PWA (Sofort-Option ohne App-Store):** Optionales Web-App-Manifest + Service Worker im Export-Bundle für sofortige 100-%-Offline-Nutzung im Flugmodus auf iOS & Android („Zum Home-Bildschirm hinzufügen“).
  - **Build-Pipeline:** Lokales CLI-Build-Skript bzw. CI-/Build-Container, der aus dem exportierten Projekt-ZIP automatisiert die Zielpakete erzeugt (perspektivisch ergänzbar um Eingabesteuerung, Audio und Physik wie Rapier WASM).

---

## 2. Modeling, Assets & Editor-Workflow

### 2.1 Asset-Browser-Thumbnails
- Echte Vorschaubilder (statische `.webp`/`.png` über das bereits vorgesehene `thumbnail`-Feld in `app/assets/models/catalog.json` oder automatisch vorgerenderte Mini-Previews) anstelle der aktuellen Font-Awesome-Platzhalter-Icons.

### 2.2 Prozedurale Grundformen & Modeling-Objekte
- Parametrische Basis-Geometrien (Würfel, Ebene, Zylinder, Kugel, Lichter, einfache Architektur-/Deko-Elemente), die wie Wegmarken und Terrain als leichtgewichtiges JSON statt als schwere GLB-Dateien gespeichert und gerendert werden.

### 2.3 Kamera-Pfad / Keyframe-Editor (`cameraPath.json`)
- Visuelles Anlegen und Bearbeiten von Kamera-Stationen/Splines direkt im Editor für Scroll-Storytelling-Websites (exportierbar ins Template-ZIP für den `ThreeStagePlayer`).

### 2.4 Script-Editor Workspace
- Ausbau des bislang deaktivierten **Scripting**-Workspaces für eigene prozedurale Objekte, Animationen oder Interaktions-Skripte.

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

### 2.8 Animation-Workspace im After-Effects-Stil (Timeline, Ebenen & Keyframes)
- Ausbau des **Animation**-Workspaces mit einer unteren **Zeitleiste (Timeline)** nach Adobe-After-Effects-Vorbild:
  - Zeitsteuerung mit Playhead/Scrubber, Play/Pause, Loop, Dauer & FPS sowie Timeline-Zoom.
  - Ebenen- und Eigenschafts-Spuren für Szenenobjekte, Kamera, Lichter, Wind und Effekte (Position, Drehung, Skalierung, Kamera-Ziel/FOV, Windstärke, Lichtintensität, Sichtbarkeit).
  - Keyframes mit wählbarer Interpolation/Easing (Linear, Ease In/Out, Bezier) sowie Serialisierung & Export im Template-ZIP (`animation.json`) für den `ThreeStagePlayer`.

### 2.9 Import eigener Texturen & GLB-Modelle im Editor
- **GLB-/glTF-Modell-Import:** Eigene `.glb`-Dateien direkt per Datei-Dialog oder Drag & Drop in den Editor/Asset-Browser laden, sofort auf dem Terrain platzieren und beim Projekt-/Template-ZIP-Export automatisch mitbündeln.
- **Eigene Texturen & PBR-Layer:** Import eigener Bilddateien (`.webp`, `.png`, `.jpg`) bzw. kompletter PBR-Sets (Albedo, Normal, Roughness/Height/AO) für Objekte und eigene Terrain-Pinsel-Layer, ohne Dateien manuell in `app/assets/` und `catalog.json` registrieren zu müssen.

### 2.10 Projektplanung & Multi-Szenen-Verwaltung (Game-Editor-Architektur) ✅
- [x] **Projekt-Verwaltung & Manifest (`project.json` / `ProjectWorkspace.js`):** Anlegen, Umbenennen, Duplizieren, Löschen und Startszene-Markierung im neuen Sidebar-Tab **`Projekt`** inkl. Projekt-/Szenen-Chip in der Menüleiste.
- [x] **Multi-Szenen-Workflow & Szenenwechsel:** Ein Projekt umfasst mehrere unabhängige Szenen (z. B. *Galaxiekarte*, *Planeten-Ansicht*, *Hauptszene*) mit automatischem Zustandserhalt beim Wechseln sowie deklarativer Objekt-Interaktion **`Szene wechseln`** (`action: 'scene'`).
- [x] **Szenentyp „Weltraum (Ohne Terrain)“ (`terrainType: 'none'`):** Neue Vorlage `Space` mit kamera-gekoppeltem GPU-Sternenfeld (`SpaceBackdrop.js`), 4 flach unter `Y = 0` gestapelten, im Inspector frei modulierbaren 3D-Nebelwolken (`Procedural/SpaceCloud/NebulaCloud.js`) sowie optionalem `Sonnensystem (Prozedural)`-Asset (`Procedural/SpaceSystem/StarSystem.js`) im Asset-Browser (`Weltraum`), komplett ohne Terrain-Zwang (Platzierung & Dragging fallen sauber auf die Y=0-Ebene zurück).
- [x] **Multi-Szenen-Persistenz & ZIP-Export:** Vollständiges Speichern/Laden im Temporärspeicher (`localStorage`) & Projekt-JSON sowie Multi-Szenen-ZIP-Export (`project.json` + `Scenes/<id>/template.json` + gemeinsam genutzte `Models/`) als direkte Übergabe an den **Standalone Runtime-Player** (`1.2`).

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
