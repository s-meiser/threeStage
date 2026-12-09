# ThreeStage — Ideen & Roadmap

Sammlung geplanter Erweiterungen und langfristiger Produktideen für **ThreeStage**.

---

## 1. Export & Weiterverwendung

### 1.1 Kompletter Szenen-GLB-Export (für Blender / Godot / Unity)
- Export der gesamten aktiven Szene (Terrain inkl. Höhenfeld/Gauß-Hügeln + alle platzierten, transformierten GLB-Modelle) als **eine einzige `.glb`-Datei**.
- Ziel: Schnelles Level-/Szene-Prototyping im Browser mit direktem 1-Klick-Import in Blender, Godot oder Unity.

### 1.2 Standalone Runtime-Player (`player/` & `examples/`)
- Leichtgewichtige, eigenständige ES6-Runtime (`ThreeStagePlayer`, optional zusätzlich als Web Component `<three-stage src="...">`), ohne Editor-UI und ohne Symfony-Abhängigkeit.
- Lädt ein entpacktes Web-Export-Template (`template.json`, `Scenes/*.json`, `Models/*.webp.glb`) inkl.:
  - prozeduralem Just-in-Time-Terrain (`terrain.json` + `terrainOperations.json`),
  - 3D-Wegmarken (`MarkerWorld`, inkl. `badge`, `billboard`, Scroll-Fade-Hooks),
  - einheitlichem `InteractionController` (`section`, `url`, `event` → `threestage:interact`).
- Ergänzt durch 1–2 schlanke Minimal-Beispiele unter `examples/` (z. B. *Basic Embed* & *Interactive Hotspots*), damit jeder Nutzer nach dem Export sofort eine lauffähige Vorlage für die eigene Website hat.

### 1.3 Zero-Code Web-Demo im ZIP (optional)
- Option beim Export, eine fertige `index.html` + gebündelte `player.js` direkt mit ins ZIP zu packen.
- Nutzer entpackt das ZIP auf Webspace / GitHub Pages / Netlify → sofort lauffähig ohne eigenen Code.

### 1.4 ZIP-Vorlagen direkt im Editor importieren (`Datei → ZIP importieren`)
- Import eines zuvor exportierten ThreeStage-ZIP-Archivs direkt im Browser, ohne manuelles Entpacken und Registrieren in `TemplateRegistry.js`.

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

---

## 3. Code-Qualität & Wartbarkeit

### 3.1 Aufteilung von `Data/Constants.js`
- Bei weiterem Wachstum Aufteilung der zentralen `Constants.js` in thematische Konstanten-Module (z. B. UI-Konstanten, 3D-/Szenen-Konstanten, Serialisierungs-/Format-Konstanten) inkl. passender Anpassung von `AGENTS.md`.

### 3.2 Zusätzliche GLB-Kompression für Web-Assets
- Optionale Meshopt-/Draco-Optimierung (z. B. via `gltf-transform`) für größere Web-Modelle wie `treea.webp.glb`, um die Ladezeiten auf Mobilfunk (4G/5G) weiter zu drücken.

---

## 4. Rendering & GPU-Architektur

### 4.1 GPU-Compute-Simulationen (`WebGPURenderer` & TSL)
- Aufbauend auf dem umgestellten `WebGPURenderer` + TSL (`three/webgpu`, `three/tsl`) Nutzung von WebGPU Compute-Shadern für:
  - GPU-basiertes Frustum-Culling & LOD für sehr große, dichte Gras- und Vegetationsflächen,
  - GPU-Partikelsysteme (Regen, Schnee, fallendes Laub, Nebelschwaden),
  - erweiterte Wind-, Kollisions- und Physik-Simulationen direkt auf der GPU.
