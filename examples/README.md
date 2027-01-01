# ThreeStage Runtime-Player — Beispiele

Diese minimalen Beispiele zeigen, wie exportierte ThreeStage-Projekte (`project.json` oder `template.json`) mit dem **Standalone Runtime-Player** (`ThreeStagePlayer` / `<three-stage>`) ohne Editor-UI und ohne Symfony-Abhängigkeit eingebunden werden.

## Direkt im lokalen Stack testen

Wenn der Docker-Stack läuft (`http://localhost:5547/`), steht der fertige Standalone-Player direkt unter:

- `http://localhost:5547/player` (Standard: Weltraum-Vorlage)
- `http://localhost:5547/player?template=waldweg`
- `http://localhost:5547/player?src=/build/editor-templates/Space/template.json`
- `http://localhost:5547/player?temp=1` (Live-Vorschau des zuletzt im Editor gespeicherten Einzel- oder Multi-Szenen-Projekts)

Im Editor lässt sich die Live-Vorschau zudem direkt über **Datei → Im Player testen** öffnen.

## Enthaltene Beispiele

1. **`basic-embed/index.html`** — Einzeilige Einbindung über die Web Component `<three-stage src="...">` inklusive Kamera-Grenzen (`min-distance`, `max-distance`, `max-polar-angle`).
2. **`interactive-hotspots/index.html`** — Programmatische Nutzung von `ThreeStagePlayer` mit `threestage:ready`, `threestage:interact`, `threestage:scenechange`, Scroll-Fade-Hook (`setScrollProgress`) und Szenenwechsel.

## Eigenes exportiertes ZIP verwenden

1. Im ThreeStage-Editor **Datei → Exportieren → Für Web (ZIP)** ausführen.
2. Das ZIP entpacken (enthält `project.json`, `template.json` bzw. `Scenes/<id>/template.json` und `Models/*.webp.glb`).
3. `src` auf `./pfad-zum-export/project.json` (Multi-Szene) oder `./pfad-zum-export/template.json` (Einzelszene) setzen und über einen beliebigen statischen Webserver ausliefern.
