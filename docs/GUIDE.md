# ThreeStage — Benutzerhandbuch

Dieses Handbuch beschreibt alle Arbeitsbereiche, Werkzeuge, Tastaturbefehle, Wind-/Physik-Optionen sowie Exportformate des **ThreeStage 3D-Szeneneditors**.

> Zurück zur Projektübersicht: [README.md](../README.md) · Ausführliche Scripting-API: [SCRIPTING.md](SCRIPTING.md) · Ideen & Ausblick: [ROADMAP.md](ROADMAP.md)

---

## Inhaltsverzeichnis

1. [Navigation, Maus & Tastaturbefehle](#1-navigation-maus--tastaturbefehle)
2. [Layout-Workspace (Ebenen, Kamera, Szene & Projekt)](#2-layout-workspace-ebenen-kamera-szene--projekt)
3. [Modeling-Workspace (Werkzeuge, Terrain-Pinsel, Asset-Browser & Optionsleiste)](#3-modeling-workspace-werkzeuge-terrain-pinsel-asset-browser--optionsleiste)
4. [Prozedurale Assets, Weltraum-Szenen & Geländeformen](#4-prozedurale-assets-weltraum-szenen--geländeformen)
5. [Wind-System (Globales & lokales Windfeld)](#5-wind-system-globales--lokales-windfeld)
6. [Animation-Workspace (Zeitleiste, Ebenen & Keyframes)](#6-animation-workspace-zeitleiste-ebenen--keyframes)
7. [Scripting-Workspace & In-Game-HUD-API (`ctx.ui`)](#7-scripting-workspace--in-game-hud-api-ctxui)
8. [Standalone Runtime-Player & Web-Einbettung](#8-standalone-runtime-player--web-einbettung)
9. [Speichern, Undo/Redo, 1-Klick App-/APK-Export & ZIP-Archive](#9-speichern-undoredo-1-klick-app-apk-export--zip-archive)

---

## 1. Navigation, Maus & Tastaturbefehle

Über **`Hilfe → Tastaturbefehle`** lässt sich jederzeit das interaktive **digitale QWERTZ-Keyboard** einblenden. Belegte Tasten sind farblich hervorgehoben; beim Überfahren, Anklicken oder echten Drücken auf deiner Tastatur wird oben direkt die zugehörige Funktion angezeigt.

![Interaktives digitales QWERTZ-Keyboard in ThreeStage](screenshots/keyboard-overlay.png)

### Maussteuerung

| Aktion | Funktion |
| :--- | :--- |
| **Linksklick + Ziehen** | Kamera um das Blickziel drehen *(im Modeling-Auswahlmodus über einem ungesperrten Objekt: Objekt über das Terrain verschieben)* |
| **Rechtsklick + Ziehen** | Kamera verschieben (Pan) |
| **`Shift / Alt + Rechtsklick + Ziehen`** | **Photoshop-Geste im Modeling-Modus:** horizontal = **Radius / Größe**, vertikal = **Härte / Stärke** direkt im 3D-Viewport anpassen (`Shift` funktioniert auch unter Linux/Ubuntu ohne WM-Konflikt) |
| **`Leertaste` + Maus ziehen** | **Sicher navigieren (temporäres Hand-Werkzeug):** dreht/verschiebt die Kamera, ohne Objekte zu greifen oder versehentlich zu platzieren |
| **Mausrad** | Zoomen |

### Tastaturbefehle

| Taste / Kombination | Bereich | Funktion |
| :--- | :--- | :--- |
| **`W` / `S`** | Global | Kamera nach oben / unten bewegen (Welt-Y-Achse) |
| **`A` / `D`** | Global | Kamera nach links / rechts bewegen |
| **`Q` / `E`** | Global | Kamera entlang der Blickrichtung vorwärts / rückwärts bewegen |
| **`Leertaste` (halten)** | Modeling | Temporäres Hand-Werkzeug (Kamera drehen/verschieben, auch mitten im Platzier-/Stempelmodus) |
| **`H`** | Modeling | Dauerhaft auf das **Hand-Werkzeug** umschalten |
| **`V`** | Modeling | Zurück zum **Auswahl-Werkzeug (Pfeil)** wechseln |
| **`B`** | Modeling | **Terrain-Pinsel (Boden bemalen)** direkt aktivieren |
| **`K`** | Animation | Keyframe mit aktuellem Szenenwert am Playhead setzen |
| **`Strg + Enter`** | Scripting | Skripte live im Viewport testen / neu starten |
| **`Strg + Z`** | Global | Letzte Änderung rückgängig machen (**Undo**) |
| **`Strg + Y`** oder **`Strg + ⇧ + Z`** | Global | Änderung wiederherstellen (**Redo**) |
| **`Esc`** | Global | Objekt-Drag abbrechen (stellt Ursprungsposition wieder her), Platziermodus beenden, Menüs & Dialoge schließen |
| **`Enter`** | Eingabefelder | Werteingabe in Kamera- und Eigenschaftsfeldern übernehmen |

---

## 2. Layout-Workspace (Ebenen, Kamera, Szene & Projekt)

Der **Layout-Workspace** dient der Gesamtstruktur deines Projekts und deiner Szenen. Über die Icon-Leiste am Rand der rechten Sidebar wechselst du zwischen **Ebenen**, **Kamera**, **Szene** und **Projekt**:

| Ebenen | Kamera | Szene |
| :---: | :---: | :---: |
| <img src="screenshots/layout-layers.png" alt="Ebenen-Baum und Objekt-Inspektor" height="340" /> | <img src="screenshots/layout-camera.png" alt="Kamera-Einstellungen mit Slidern" height="340" /> | <img src="screenshots/layout-scene-wind.png" alt="Szene-Einstellungen inkl. Wind" height="340" /> |

### Ebenen
- **Vollständiger Szenenbaum:** verwaltet `Licht`, `Landschaft` (`Terrain`, `Gras`, `Streusteine`), `Modelle`, Wegmarken (`#1 – Wegmarke 1`, …) sowie eigene **Gruppen & Untergruppen** (Footer-Buttons `+`, Gruppen-Icon, Papierkorb).
- **Drag-and-Drop:** Elemente und Wegmarken lassen sich per Ziehen in eigene Gruppen einsortieren.
- **Sichtbarkeit & Sperre:** Das **Auge** blendet Ebenen/Unterbäume ein oder aus. Das **Schloss** sperrt Objekte gegen versehentliches Auswählen/Verschieben im 3D-Viewport — Sperren auf Gruppen vererben sich automatisch auf alle untergeordneten Objekte.
- **Direktsprung zu Wegmarken:** Klick auf das farbige `#1`–`#4`-Badge springt direkt in den Modeling-Inspektor der jeweiligen Wegmarke.
- **Geländegeometrie & Textur-Template (PBR):** Bei ausgewähltem `Terrain` lassen sich Breite (X), Tiefe (Z), Segmentauflösung sowie das globale 3-Layer-PBR-Material (`Waldboden & Pfad (PBR)` oder `Neutral / Mal-Leinwand (PBR)`) inklusive Tiling, Höhe und Normalenstärke direkt anpassen.

### Kamera
- Live-Slider und numerische Eingaben für **Position (X/Y/Z)**, **Blickziel (X/Y/Z)** sowie **Projektion** (*Sichtwinkel / FOV*, *Seitenverhältnis*, *Nahgrenze*, *Ferngrenze*, *Zoomfaktor*).

### Szene
- **Nebel:** Aktivieren/Deaktivieren, Farbe und exponentielle Dichte (`FogExp2`).
- **Hintergrund:** Volltonfarbe an/aus (aus = transparenter Himmel/CSS-Verlauf; im Weltraum-Template `SpaceBackdrop`-Sternenfeld).
- **Darstellung:** Belichtung (`toneMappingExposure`) und globale Schatten (`shadowMap`).
- **Wind:** Globales oder lokales Windfeld (siehe [Abschnitt 5](#5-wind-system-globales--lokales-windfeld)).

### Projekt (Multi-Szenen-Verwaltung)
- Über den Tab **Projekt** (oder den Projekt-/Szenen-Chip ganz rechts in der Menüleiste) verwaltest du mehrere unabhängige Szenen in einem Projekt (`project.json`, z. B. *Galaxiekarte* + *Planeten-Ansicht*):
  - Projekt- und Szenennamen bearbeiten,
  - neue Szenen aus Vorlagen (`Empty`, `Weltraum (Ohne Terrain)`, `Waldweg`) hinzufügen,
  - bestehende Szenen duplizieren, löschen oder als **Startszene** markieren,
  - beim Szenenwechsel bleibt der Zustand jeder Szene automatisch erhalten (inkl. handbemalter Terrain-Splat-Maps).

---

## 3. Modeling-Workspace (Werkzeuge, Terrain-Pinsel, Asset-Browser & Optionsleiste)

Der **Modeling-Workspace** ist auf das direkte Platzieren, Bemalen, Anpassen und Gestalten im 3D-Viewport ausgerichtet.

![Modeling-Workspace mit Boden-Pinsel-Optionsleiste, 3D-Auswahlrahmen und geteilter Sidebar](modeling-workspace.png)

### Linke Werkzeugleiste

| Werkzeugleiste & Cube+-Menü | Geteilte Modeling-Sidebar |
| :---: | :---: |
| <img src="screenshots/modeling-tools-menu.png" alt="Modeling-Werkzeugleiste mit Hand, Pfeil, Cube+ und Gelände" height="360" /> | <img src="screenshots/modeling-properties.png" alt="Modeling-Sidebar mit Übersicht oben und Kontext-Inspektor unten" height="360" /> |

1. **Hand (`H` / `Leertaste` halten):** Kamera frei drehen & verschieben, ohne Objekte anzuwählen.
2. **Auswählen (`V`):** Objekte im Viewport per Hover-Rahmen erkennen, anklicken und per Ziehen direkt über das Terrain (bzw. in Weltraum-Szenen entlang der `Y = 0`-Ebene) bewegen.
3. **Objekt hinzufügen (`Cube+`):** kategorisiertes Schnellmenü (*Basis*, *Natur*, *Objekte*, *Weltraum*) sowie Direktlink zum **Asset-Browser**. Bereits vor dem Klick zeigt eine 1:1 normalisierte **3D-Wireframe-Bounding-Box** samt Footprint die exakte Größe und Drehung.
4. **Gelände formen (`Berg+`):** wählt eine prozedurale Geländeform (z. B. *Gauß-Hügel*) mit hangangepasstem **3D-Pinselring** und platziert sie per Klick exakt an der geklickten Terrain-Stelle.
5. **Boden bemalen (`Pinsel` / `B`):** malt 3D-PBR-Splat-Layer (*Waldweg (Steinig)*, *Waldboden (Moos)*, *Herbstlaub*) oder radiert weich zurück auf neutralen Boden (*Neutral / Radieren*) — direkt auf das 512×512-Heightfield-Splat-Canvas mit konzentrischem 3D-Pinselring (Außenradius + innerer Härte-Kern), `Strg+Z`/`Strg+Y`-Undo/Redo und automatischer Persistenz beim Speichern & Exportieren.

### Werkzeug-Optionsleiste (unter der Menüleiste)
Sobald ein Objekt, eine Wegmarke, eine Geländeform oder der Terrain-Pinsel aktiv ist, erscheint direkt unter der Menüleiste eine kompakte Optionsleiste:

- **Modelle & prozedurales Gras:**
  - `Größe (%)` — Vorab-Skalierung (`10–400 %`)
  - `Variation (±%)` — zufällige Größenabweichung je platziertem Exemplar
  - `Drehung (°)` + `Zufällig` — feste oder automatische Zufallsdrehung um die Y-Achse
  - `Wind` — legt direkt beim Platzieren fest, ob das Objekt Wind empfängt (bei prozeduralem Gras standardmäßig aktiv)
- **Wegmarken:** `Größe (%)`, `Drehung (°)` und `Zur Kamera` (Billboard)
- **Geländeformen (Gauß-Hügel):** `Radius` und `Stärke` *(positive Werte erzeugen Hügel, negative Werte stempeln direkt Senken/Täler!)*
- **Boden-Pinsel (`B`):** `Layer`, `Radius (m)`, `Härte (%)` und `Stärke (%)` — live anpassbar per **`Shift / Alt + Rechtsklick ziehen`**.
- **Für alle Werkzeuge:** **`Mehrfach`** (Stempel-Modus: Werkzeug bleibt nach jedem Klick aktiv, bis `Esc` oder **Fertig** gedrückt wird) sowie ein Reset-Button.

### Asset-Browser & geteilte Modeling-Sidebar
- Der **Asset-Browser** (über die rechte Sidebar-Rail oder `Cube+ → Asset-Browser …`) bietet Kategoriesuche (`Alle`, `Basis`, `Natur`, `Objekte`, `Weltraum`), Volltextsuche und **Lazy Loading** — Modelle werden erst bei Verwendung geladen und geteilt gecacht.
- Die **Modeling-Sidebar** ist zweigeteilt:
  - **Oben:** kompakte Übersicht aller platzierten *Modelle* (ohne technische GLB-Submeshes), *Wegmarken* (mit Badge-Nummer), *Geländeformen* und *Streuobjekte* (standardmäßig eingeklappt).
  - **Unten:** reiner Kontext-Inspektor mit Auswahl-Header, Breadcrumb-Pfad, **Transformation** (inkl. optionalem *Gemeinsam skalieren*), **Interaktion** (`Kapitel / Anker`, `URL`, **`Szene wechseln`**, `Event`) und **Wind / Physik** (bzw. bei Nebelwolken/Sonnensystemen eigene Parameter-Sektionen).

---

## 4. Prozedurale Assets, Weltraum-Szenen & Geländeformen

Neben optimierten `.webp.glb`-Modellen bringt ThreeStage eigene, leichtgewichtige prozedurale 3D-Generatoren unter `app/assets/Controller/Editor/Procedural/` mit:

![Weltraum-Vorlage mit GPU-Sternenfeld, 3D-Nebelwolken und Projekt- & Szenenverwaltung](screenshots/space-workspace.png)

- **Weltraum-Szenen (`Weltraum (Ohne Terrain)` / `terrainType: 'none'`):**
  - **Kamera-gekoppeltes GPU-Sternenfeld (`World/SpaceBackdrop.js`):** Mehrskalige funkelnde Sterne bleiben unabhängig von der Kameraposition stabil im Hintergrund.
  - **3D-Nebelwolken (`Procedural/SpaceCloud/NebulaCloud.js`):** Mehrschichtige, flach unter `Y = 0` gestapelte 3D-Wolken auf Basis einer geteilten, nahtlosen 256×256-RGBA-Noise-Textur — im Inspector frei modulierbar (Stil-Preset, Kern-/Außenfarbe, Dichte, Kontrast, Schichtanzahl, Mischmodus `Additiv`/`Normal` für helle Nebel & dunkle Staubwolken).
  - **Sonnensystem (`Procedural/SpaceSystem/StarSystem.js`):** Prozedurales 3D-Sternensystem mit zentralem Stern, umlaufenden Planeten und Orbit-Ringen direkt im Asset-Browser (`Weltraum`).

- **Wegmarke (`WaypointPin`):** 3D-Pin mit schwebendem Leuchtrahmen, Bodenpunkt, editierbarer Beschriftung (`01`–`99`), optionaler Kamera-Ausrichtung (`World/Billboard.js`) und deklarativer Klick-Interaktion.
- **Baum (Prozedural) (`TreeA`):** WebGL-Kurven- und Laub-Rekonstruktion aus komprimierten Binärparametern + WebP-Texturen (~2,8 MB statt ~8 MB `.webp.glb`), im `Waldweg`-Template bereits als Standardbaum eingebunden.
- **Prozedurales Gras (`MeadowGrass` & `HighQualityGrass`):**
  - `Gras-Teppich (Prozedural)` & `Grashalm (Prozedural)` (16 botanische Halm-Varianten mit Albedo-/Normal-Atlas)
  - `Wiesengras (HQ)`, `Kurzer Rasen (HQ)` & `Wildgras mit Samenständen (HQ)` (gefaltete 3D-Blätter & verzweigte Samenstände)
  - **Automatische Terrain-Anschmiegung:** Alle prozeduralen Gras-Teppiche passen ihre einzelnen Halmwurzeln beim Platzieren, Ziehen, Drehen/Skalieren sowie bei Gauß-Hügeln automatisch an Hänge an — keine schwebenden Kanten.
- **Geländeformen (`TerrainOperations`):** Nicht-destruktive Gauß-Hügel und Senken werden live auf das Terrain gerechnet und separat in `Scenes/terrainOperations.json` gespeichert.
- **Archiviertes Boden-Modul (`Terrain/DetailedGroundTexture.js`):** Wiederverwendbare Value-Noise-Bodenmischung mit Anti-Tiling-Detail-Shader für künftige Terrain-Templates.

---

## 5. Wind-System (Globales & lokales Windfeld)

Das GPU-basierte **`WindSystem`** (`World/WindSystem.js`) läuft komplett im Vertex-Shader (bei ausgeschaltetem Wind oder verstecktem Browser-Tab pausiert der Render-Loop automatisch → **0 % Leerlauf-CPU**):

1. **Global steuern (`Layout → Szene → Wind`):**
   - `Aktiv`: schaltet die Wind-Animation global ein oder aus (Standard: *aus*).
   - `Stärke`, `Geschwindigkeit`, `Richtung (°)`, `Turbulenz`: formen wandernde 2D-Windwellen und Böen.
   - `Position X / Y / Z` & `Radius (0 = global)`: mit `Radius = 0` wirkt der Wind überall; mit `Radius > 0` entsteht ein **lokales kugelförmiges Windfeld** mit weichem Abfall um die gewählte Position.
2. **Pro Objekt aktivieren (`Wind / Physik` im Objekt-Inspektor):**
   - Setze bei beliebigen Modellen, Einzel-Meshes (z. B. nur auf `Reconstructed leaves` bei `TreeA`) oder ganzen Gruppen (z. B. `Landschaft → Gras`) den Haken **`Empfängt Wind`** und passe bei Bedarf den **`Wind-Einfluss`** (`0–3`) an.
   - Alle Einstellungen werden sauber in `Scenes/environment.json` und `Scenes/objects.json` gespeichert und im ZIP-Export mitgenommen.

---

## 6. Animation-Workspace (Zeitleiste, Ebenen & Keyframes)

Der **Animation-Workspace** dockt eine größenverstellbare **Zeitleiste im After-Effects-Stil** unterhalb des interaktiven 3D-Viewports an:

![Animation-Workspace mit unterer Zeitleiste, Spuren und Keyframe-Inspektor](screenshots/animation-workspace.png)

- **Multi-Clip-Steuerung:** Verwalte mehrere benannte Clips (`Hauptanimation`, `PlanetOrbit`, …) inkl. **Play/Pause (`Leertaste`)**, **Stop**, **Loop**, **Autoplay** (automatischer Start im Runtime-Player & in Apps), Dauer, FPS (`24/30/60`) und Timeline-Zoom.
- **Unterstützte Spuren:**
  - **Szenenobjekte, Gruppen & Wegmarken:** `Position`, `Drehung (° X/Y/Z)`, `Skalierung`, `Sichtbarkeit`
  - **Kamera:** `Position`, `Blickziel`, `Sichtwinkel (FOV)`
  - **Lichter:** `Lichtintensität`, `Sichtbarkeit`
  - **Wind (Global):** `Windstärke`
- **Keyframes & Interpolation:** Setze Keyframes per **`K`**, `◆`-Button oder Doppelklick auf eine Spur, verschiebe Keyframe-Rauten direkt per Drag & Drop entlang der Zeitachse und wähle im unteren **Keyframe-Inspektor** zwischen **Linear**, **Ease In**, **Ease Out**, **Ease In / Out**, **Cubic Bezier** (mit `P1`/`P2` & SVG-Kurvenvorschau) sowie **Sprung (Step)**.
- **Export & Player:** Alle Clips werden im Temporärspeicher, im Undo/Redo-Verlauf und beim Export als `Scenes/animation.json` gespeichert und im **Runtime-Player** (sowie über `ctx.playAnimation(...)` aus Skripten) live abgespielt.

---

## 7. Scripting-Workspace & In-Game-HUD-API (`ctx.ui`)

Im **Scripting-Workspace** schreibst du JavaScript-Spiellogik direkt neben dem 3D-Viewport — inkl. Zeilennummern, Echtzeit-Syntax-Highlighting, Multi-Skript-Verwaltung, Zielbindung (`Aktive Szene` oder einzelnes 3D-Objekt/Wegmarke), fertigen Game-Vorlagen und Live-Konsole:

![Scripting-Workspace mit laufender Nova Celestial 4X-HUD-Demo über dem 3D-Viewport](screenshots/scripting-workspace.png)

- **Nicht-destruktiver Testmodus (`Testen` / `Strg + Enter`):** Führt alle aktiven Skripte direkt im Editor-Viewport inklusive 3D-Klick-Raycasting und HUD-Vorschau aus. Beim Klick auf **`Stoppen`** (oder beim Workspace-Wechsel) werden alle getesteten Objekt-/Kamera-Änderungen sauber auf den vorherigen Editor-Stand zurückgesetzt.
- **Lifecycle-Hooks:** `onStart(ctx)`, `onUpdate(ctx, dt)`, `onClick(ctx, hit)` und `onStop(ctx)` mit sicherer API (`ctx.scene`, `ctx.camera`, `ctx.target`, `ctx.state`, `ctx.getObject()`, `ctx.listObjects()`, `ctx.setCameraPose()`, `ctx.setWind()`, `ctx.playAnimation()` / `pauseAnimation()` / `stopAnimation()`, `ctx.switchScene()`, `ctx.log()`).
- **In-Game-HUD-API (`ctx.ui`):** Baut ohne externes Framework direkt über dem 3D-Canvas (auch in exportierten Offline-PWAs & Android-APKs mit Safe-Area-Unterstützung) spielbare Oberflächen:
  - `ctx.ui.bar({position: 'top' | 'bottom', items: [...]})` — Ressourcen-Leisten & Bottom-Menüs mit `.setValue(id, value)`
  - `ctx.ui.button({label, position, variant, onClick})` — schwebende Aktions-Buttons
  - `ctx.ui.card({title, subtitle, rows, actions, position})` — Infokarten (z. B. Planeten- oder Flotten-Details)
  - `ctx.ui.toast(text, {tone, durationMs})` — kompakte Status-Einblendungen
- **Export & Player:** Skripte werden in `Scenes/scripts.json` exportiert und laufen automatisch im **Runtime-Player**, in **Offline-PWAs** und in **Android-APKs**.
- **Ausführliches Handbuch:** Alle Lifecycle-Hooks, Speicherstufen, `ctx`-/`ctx.ui`-Methoden und Praxis-Rezepte (z. B. Zoom-Buttons, rotierende Planeten, Multi-Szenen-Navigation) findest du in **[docs/SCRIPTING.md](SCRIPTING.md)**.

---

## 8. Standalone Runtime-Player & Web-Einbettung

Der eigenständige **Runtime-Player** (`app/assets/Player/ThreeStagePlayer.js` & Web Component `<three-stage>`) rendert exportierte Projekte und Vorlagen ohne Editor-UI auf WebGPU (mit automatischem WebGL2-Fallback für Mobilgeräte) inkl. Touch-Steuerung, Keyframe-Animationen, Gameplay-Skripten (`ctx.ui`-HUDs) und Klick-Interaktionen (`section`, `url`, `scene`, `event`).

![Inline Runtime-Player im ThreeStage-Editor](screenshots/runtime-player.png)

- **Direkt im Editor testen (Tab `Runtime-Player`):** Schaltet in eine Vollbild-Live-Vorschau im Viewport (der Editor-Renderer pausiert automatisch zur GPU-Entlastung) mit Renderer-Badge (`WEBGPU`/`WEBGL`), Szenen-Auswahl bei Multi-Szenen-Projekten, **`Neu laden`** und **`Neuer Tab`**.
- **In eigenem Tab öffnen (`Datei → Im Player testen`):** Sichert das aktuelle Projekt temporär und öffnet `/player?temp=1`.
- **Einbetten in eigene Websites:** Fertige Minimal-Beispiele findest du unter [`examples/basic-embed/`](../examples/basic-embed/) und [`examples/interactive-hotspots/`](../examples/interactive-hotspots/) (Dokumentation in [`examples/README.md`](../examples/README.md)).

---

## 9. Speichern, Undo/Redo, 1-Klick App-/APK-Export & ZIP-Archive

| Datei- & Exportmenü | 1-Klick App- / Spiel-Export |
| :---: | :---: |
| <img src="screenshots/file-export-menu.png" alt="Datei-Menü mit Player-Start, 1-Klick App-Export, Web-ZIP und HQ-Archiv-ZIP" height="360" /> | <img src="screenshots/app-export-dialog.png" alt="1-Klick App-/Spiel-Export-Dialog für Android APK, Offline-PWA und iOS Xcode" height="360" /> |

- **Temporäres Speichern (`Datei → Speichern`):** sichert den aktuellen Projektstand (inkl. aller Szenen und handbemalter Terrain-Splat-Maps) direkt im Browser-`localStorage` und stellt ihn beim nächsten Öffnen wieder her.
- **Undo / Redo (`Bearbeiten` oder `Strg+Z` / `Strg+Y`):** deckt Szenenänderungen, Terrain-Pinselstriche, Objekt-Drags, Geländeformen, Wegmarken und Wind-Einstellungen ab.
- **1-Klick App- / Spiel-Export (`Datei → Exportieren → App / Spiel exportieren…`):** Exportiert dein Projekt als **reines Vollbild-Spiel ohne Editor- oder Debug-HUD**:
  - **Android App (`.apk`):** Baut direkt im Hintergrund über den internen Docker-Worker `app-builder` (Capacitor 7 + Android SDK 35, ohne Android Studio auf dem Host) eine sofort installierbare Offline-APK mit Live-Fortschritt und automatischem Download.
  - **Web-App / Offline-PWA (`.zip`):** Sofort im Browser erzeugt — enthält fertige `index.html`, Runtime-Chunks (mit relativem `publicPath`), `manifest.webmanifest`, PNG/SVG-Icons und Pre-Cache-Service-Worker (`sw.js`) für Webspace sowie Offline-/Flugmodus auf Android & iOS.
  - **iOS App (Xcode-Projekt `.zip`):** Erzeugt ein fertig synchronisiertes Capacitor-iOS-Projekt für Xcode unter macOS oder den vorbereiteten GitHub-Actions-Workflow (`.github/workflows/build-mobile.yml`).
- **Modulare Vorlagen-ZIPs (`Datei → Exportieren`):**
  - **`Für Web (ZIP)`:** exportiert die modularen JSON-Dateien (`project.json` bzw. `Scenes/*.json`, inkl. `terrainMaterial.json` + `Terrain/splatMap.png`), nur tatsächlich verwendete `.webp.glb`-Modelle sowie ggf. `Procedural/<generator>/`-Pakete.
  - **`Originalqualität / Archiv (ZIP)`:** nutzt für verwendete GLB-Modelle die unkomprimierten HQ-Quellen aus `models/hq/` (on-demand über `/editor/models/hq/{filename}`), bündelt ebenfalls `Procedural/`-Pakete und backt zusätzlich `Models/terrain.glb`.
