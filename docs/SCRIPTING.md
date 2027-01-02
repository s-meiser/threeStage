# ThreeStage — Scripting-Handbuch & API-Referenz

Dieses Handbuch erklärt ausführlich, **wie der Scripting-Workspace funktioniert**, **wie und wo deine Skripte gespeichert werden** und welche **Lifecycle-Hooks, 3D-Methoden und `ctx.ui`-HUD-Bausteine** dir für eigene Spiele (z. B. **Nova Celestial**), interaktive Web-Demos und native Android-APKs zur Verfügung stehen.

> Zurück zur Projektübersicht: [README.md](../README.md) · Allgemeines Editor-Handbuch: [GUIDE.md](GUIDE.md) · Ideen & Ausblick: [ROADMAP.md](ROADMAP.md)

![Scripting-Workspace mit laufender Nova Celestial 4X-HUD-Demo über dem 3D-Viewport](screenshots/scripting-workspace.png)

---

## Inhaltsverzeichnis

1. [Wie werden Skripte gespeichert und exportiert?](#1-wie-werden-skripte-gespeichert-und-exportiert)
2. [Wie funktioniert der Scripting-Editor?](#2-wie-funktioniert-der-scripting-editor)
3. [Lifecycle-Hooks (`onStart`, `onUpdate`, `onClick`, `onStop`)](#3-lifecycle-hooks-onstart-onupdate-onclick-onstop)
4. [Vollständige `ctx`-API-Referenz](#4-vollständige-ctx-api-referenz)
5. [In-Game-HUD-API (`ctx.ui`) für Menüs, Buttons & Infokarten](#5-in-game-hud-api-ctxui-für-menüs-buttons--infokarten)
6. [Praxis-Rezepte für Spiele (z. B. Nova Celestial)](#6-praxis-rezepte-für-spiele-z-b-nova-celestial)
7. [Performance, Fehlerbehandlung & Best Practices](#7-performance-fehlerbehandlung--best-practices)

---

## 1. Wie werden Skripte gespeichert und exportiert?

Skripte gehören immer zur **aktuell aktiven Szene** deines Projekts (in einem Multi-Szenen-Projekt kann also z. B. die Szene *Galaxiekarte* eigene Skripte haben und die Szene *Planetenansicht* ganz andere).

### Speicherstufen im Überblick

1. **Sofort im Arbeitsspeicher + Undo/Redo (`Strg + Z` / `Strg + Y`):**
   - Jeder Tastendruck im Code-Editor aktualisiert sofort den `ScriptStore` der aktiven Szene.
   - Nach einer kurzen Tipppause (~450 ms) wird automatisch ein Undo/Redo-Snapshot angelegt — du kannst Code-Änderungen also genau wie 3D-Änderungen rückgängig machen.
   - Beim Wechseln zwischen Szenen im **`Projekt`**-Tab (z. B. *Galaxiekarte* ↔ *Planetenansicht*) wird der aktuelle Stand jeder Szene inklusive ihrer Skripte automatisch im `ProjectWorkspace` gesichert.
2. **Temporär im Browser (`Datei → Speichern`):**
   - Speichert das komplette Projekt (alle Szenen, Objekte, Kameras, Terrain-Splat-Maps, Animationen **und** Skripte) unter `localStorage` (`scene-editor:temp-project`).
   - Beim nächsten Öffnen des Editors — oder beim Starten von **`Datei → Im Player testen`** (`/player?temp=1`) — sind alle deine Skripte sofort wieder da.
   - *Wichtig:* Solange du nicht `Datei → Speichern` klickst oder exportierst, gehen Änderungen beim harten Browser-Reload verloren (genau wie bei 3D-Objekten).
3. **Export als Vorlage, Offline-PWA oder Android-APK (`Datei → Exportieren`):**
   - Beim Export (**App / Spiel exportieren…**, **Für Web (ZIP)** oder **Originalqualität / Archiv (ZIP)**) schreibt ThreeStage die Skripte automatisch als eigene modulare JSON-Datei **`Scenes/scripts.json`** (bei Multi-Szenen-Projekten unter `Scenes/<szenen-id>/Scenes/scripts.json`) und trägt sie in `template.json` unter `"scenes": { "scripts": "Scenes/scripts.json" }` ein.
   - Im **Standalone Runtime-Player**, in **Offline-PWAs** und in **Android-APKs** lädt `ThreeStagePlayer` diese Datei automatisch und startet alle Skripte mit `"enabled": true` unmittelbar nach dem Laden der Szene.

### Struktur von `Scenes/scripts.json`

```json
{
    "format": "threestage-scripts",
    "version": 1,
    "activeScriptId": "scr-abc123",
    "scripts": [
        {
            "id": "scr-abc123",
            "name": "Nova Celestial HUD",
            "enabled": true,
            "targetType": "scene",
            "targetId": "",
            "targetLabel": "Aktive Szene",
            "code": "function onStart(ctx) {\n    ctx.ui.toast('Willkommen!');\n}\n"
        }
    ]
}
```

---

## 2. Wie funktioniert der Scripting-Editor?

Der **Scripting-Workspace** liegt direkt neben dem live gerenderten 3D-Viewport. Die Trennlinie links am Editor-Panel lässt sich mit der Maus verschieben, um den Code-Bereich breiter oder schmaler zu ziehen.

### Bereiche der Oberfläche

1. **Kopfzeile & Skript-Verwaltung:**
   - **Skript-Auswahl:** Zwischen beliebig vielen Skripten derselben Szene umschalten.
   - **`+` (Neu), Stift (Umbenennen), Papierkorb (Löschen):** Skripte anlegen und organisieren.
   - **`Aktiv`-Checkbox:** Schaltet ein einzelnes Skript ein oder aus (deaktivierte Skripte bleiben gespeichert, werden beim Testen und im Runtime-Player aber ignoriert).
2. **Testmodus (`Testen` / `Strg + Enter` & `Stoppen`):**
   - Klick auf **`Testen`** (oder `Strg + Enter` direkt im Code-Editor) kompiliert alle aktiven Skripte der Szene und startet sie **live im Editor-Viewport**.
   - **Nicht-destruktiv:** Vor dem Start merkt sich ThreeStage die Positionen, Drehungen, Skalierungen und Sichtbarkeiten aller Objekte, die Kamerapose und die Windeinstellungen. Beim Klick auf **`Stoppen`** (oder beim Wechsel in einen anderen Workspace wie `Layout` oder `Modeling`) werden alle HUD-Elemente entfernt und die Szene sauber auf den Stand vor dem Testlauf zurückgesetzt.
   - **3D-Klicks im Testmodus:** Solange der Testmodus läuft, werden einfache Klicks im 3D-Viewport (ohne Kamera-Ziehen) per Raycasting an `onClick(ctx, hit)` weitergereicht — genau wie später im fertigen Spiel.
3. **Zielbindung (`Ziel`) & Code-Vorlagen (`Vorlage`):**
   - **`Aktive Szene (Global)`:** `ctx.target` ist `null`; `onClick(ctx, hit)` erhält **alle** Klicks im 3D-Viewport (inkl. Klicks auf beliebige Modelle, Wegmarken oder ins Leere).
   - **Konkretes 3D-Objekt / Gruppe / Wegmarke:** `ctx.target` zeigt direkt auf genau dieses Three.js-`Object3D`. Außerdem wird `onClick(ctx, hit)` bei objektgebundenen Skripten **nur dann** ausgelöst, wenn genau dieses Zielobjekt (oder eines seiner Kind-Meshes) angeklickt wurde!
   - **`Vorlage`:** Fügt fertige Start-Snippets ein (*Leeres Lifecycle-Skript*, *Objekt / Planet drehen*, *Klick → Animation & Szene wechseln*, *Nova Celestial: 4X-HUD & Infokarte*).
4. **Code-Editor:**
   - Synchronisierte Zeilennummern, Echtzeit-Syntax-Highlighting (Schlüsselwörter, Strings, Zahlen, Kommentare sowie `onStart`/`onUpdate`/`onClick`/`ctx`/`THREE` farblich hervorgehoben).
   - **`Tab`** fügt sauber 4 Leerzeichen ein; **`Strg + Enter`** startet/aktualisiert den Testlauf sofort.
5. **Unteres Drawer-Panel (`Konsole` & `API-Referenz`):**
   - **`Konsole`:** Zeigt alle `ctx.log(...)`, `ctx.warn(...)`, `ctx.error(...)` sowie Syntax- und Laufzeitfehler mit Zeitstempel und Skriptnamen.
   - **`API-Referenz`:** Kompakte Spickzettel-Übersicht der wichtigsten `ctx`- und `ctx.ui`-Befehle direkt beim Programmieren.

### Was passiert technisch beim Ausführen?

Jedes aktive Skript wird über `ScriptRuntime` in `"use strict"` gekapselt kompiliert und in einer eigenen `try/catch`-Schutzhülle ausgeführt. Ein Syntaxfehler oder eine Exception in deinem Code legt **niemals** den Editor oder die App lahm, sondern erscheint sauber in der Konsole (bei einem Fehler in `onUpdate` wird nur das fehlerhafte Skript gestoppt, statt 60× pro Sekunde Fehler zu spammen).

---

## 3. Lifecycle-Hooks (`onStart`, `onUpdate`, `onClick`, `onStop`)

Du kannst einfach normale benannte Funktionen auf oberster Ebene deklarieren (alle vier Hooks sind optional — schreib nur die, die du brauchst):

```js
function onStart(ctx) {
    // Läuft 1x direkt beim Start der Szene (z. B. HUD aufbauen, Startwerte setzen)
}

function onUpdate(ctx, dt) {
    // Läuft in jedem Frame (dt = vergangene Sekunden seit dem letzten Frame, z. B. 0.016)
    // Tipp: Bewegungen immer mit dt multiplizieren, damit sie auf 60 Hz & 144 Hz gleich schnell sind!
}

function onClick(ctx, hit) {
    // Läuft bei jedem sauberen Klick / Tap im 3D-Viewport (kein Kamera-Drag)
    // hit = { object: Object3D | null, name: string, markerId: string | null, point: Vector3 | null }
}

function onStop(ctx) {
    // Optional: Aufräumarbeiten beim Stoppen, Szenenwechsel oder Beenden
    // (ctx.ui-Widgets werden automatisch entfernt)
}
```

*Alternativ funktioniert auch ein explizites `return { onStart, onUpdate, onClick, onStop };` am Ende des Skripts.*

---

## 4. Vollständige `ctx`-API-Referenz

Jeder Lifecycle-Hook erhält als ersten Parameter das Kontextobjekt **`ctx`** (und global im Skript ist zusätzlich **`THREE`** mit `{ Color, Euler, MathUtils, Quaternion, Vector3 }` verfügbar):

| Eigenschaft / Methode | Beschreibung |
| :--- | :--- |
| `ctx.scene` | Aktive Three.js-`Scene` |
| `ctx.camera` | Aktive Three.js-`Camera` |
| `ctx.target` | Gebundenes `Object3D` (wenn das Skript an ein Objekt/Gruppe/Wegmarke gebunden ist, sonst `null`) |
| `ctx.state` | Gemeinsames, beschreibbares JavaScript-Objekt für alle Skripte derselben Szene (z. B. `ctx.state.turn = 1`) |
| `ctx.time` | Vergangene Laufzeit seit Skriptstart in Sekunden |
| `ctx.dt` | Delta-Zeit des aktuellen Frames in Sekunden (auf max. `0.1` s begrenzt) |
| `ctx.THREE` | Three.js-Hilfsklassen (`Vector3`, `Euler`, `Quaternion`, `Color`, `MathUtils`) |
| `ctx.getObject(nameOrId)` | Sucht ein platziertes 3D-Modell, eine Gruppe, ein Licht oder eine Wegmarke per Name oder Schlüssel (`'Baum'`, `'Sonne'`, `'marker:...'`) |
| `ctx.listObjects()` | Gibt ein Array aller platzierten Top-Level-Modelle (`scene.props.children`) zurück |
| `ctx.setCameraPose(pos, target?)` | Setzt Kamera-Position (`[x, y, z]` oder `Vector3`) und optional das Blickziel (`[x, y, z]` oder `Vector3`) |
| `ctx.setWind(config)` | Steuert das globale Windsystem live, z. B. `ctx.setWind({ enabled: true, strength: 1.4, speed: 1.2 })` |
| `ctx.playAnimation(clip?, opts?)` | Startet einen Clip aus dem **Animation-Workspace** (`clip`: ID oder Name, `null` = aktiver Clip; `opts`: `{ loop?: boolean, reset?: boolean }`). Gibt `true` zurück, wenn gestartet. |
| `ctx.pauseAnimation()` | Pausiert die laufende Keyframe-Animation |
| `ctx.stopAnimation()` | Stoppt die Keyframe-Animation und setzt die Zeit auf `0` zurück |
| `ctx.setAnimationTime(sec, clip?)` | Springt direkt zu einem bestimmten Zeitpunkt (in Sekunden) eines Animations-Clips |
| `ctx.switchScene(idOrName)` | Wechselt in einem Multi-Szenen-Projekt zu einer anderen Szene (per Szenen-ID oder Name, z. B. `'Planetenansicht'`) |
| `ctx.ui` | In-Game-HUD-Overlay-API (siehe [Abschnitt 5](#5-in-game-hud-api-ctxui-für-menüs-buttons--infokarten)) |
| `ctx.log(...args)` / `ctx.warn(...)` / `ctx.error(...)` | Schreibt formatierte Meldungen in die Scripting-Konsole (bzw. Browser-DevTools im Standalone-Player) |

---

## 5. In-Game-HUD-API (`ctx.ui`) für Menüs, Buttons & Infokarten

`ctx.ui` blendet eigenständige, modern gestaltete HTML/CSS-Overlays direkt über dem 3D-Canvas ein. Sie blockieren das 3D-Orbiting/Klicken nur direkt auf den Buttons/Karten (`pointer-events: none` auf der leeren Fläche), beachten mobile Safe-Areas (`env(safe-area-inset-*)` für Android/iOS-Notches) und werden beim Stoppen oder Szenenwechsel automatisch abgeräumt.

### `ctx.ui.bar(options)` — Top-Ressourcenleiste oder Bottom-Menü

```js
const topBar = ctx.ui.bar({
    id: 'resources',               // Eindeutige ID (erneuter Aufruf ersetzt die Leiste sauber)
    position: 'top',               // 'top' | 'bottom'
    items: [
        { id: 'title', label: 'Nova Celestial', variant: 'accent' },
        { id: 'turn', label: 'Runde', value: '1' },
        { id: 'credits', label: 'Credits', value: '1250' },
        {
            id: 'next',
            label: 'Nächste Runde ▶',
            variant: 'primary',    // 'default' | 'primary' | 'accent' | 'danger'
            onClick: () => {
                topBar.setValue('turn', '2');
                topBar.setValue('credits', '1430');
            }
        }
    ]
});
// Rückgabe-Handle: { id, setValue(itemId, nextValue), remove() }
```

### `ctx.ui.button(options)` — Schwebender Aktions-Button

```js
const zoomIn = ctx.ui.button({
    id: 'zoom-in',
    label: '+',
    position: 'bottom-right',      // 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'bottom-center'
    variant: 'primary',            // 'default' | 'primary' | 'danger'
    onClick: () => ctx.ui.toast('Reinzoomen')
});
// Rückgabe-Handle: { id, setLabel(text), remove() }
```

### `ctx.ui.card(options)` — Dunkle Glas-Infokarte (z. B. Planeten- oder Flotten-Inspektor)

```js
ctx.ui.card({
    id: 'planet-card',
    title: 'Sol III (Terra)',
    subtitle: 'Terranisch · Bewohnt',
    body: 'Ideale Bedingungen für Kolonisierung und Forschung.',
    position: 'right',             // 'right' | 'left' | 'center' | 'bottom'
    closable: true,                // Standard: true (×-Button oben rechts)
    rows: [
        { label: 'Bevölkerung', value: '12 / 16' },
        { label: 'Produktion', value: '+24' },
        { label: 'Forschung', value: '+18' }
    ],
    actions: [
        {
            label: 'Planet öffnen',
            variant: 'primary',
            onClick: () => ctx.switchScene('Planetenansicht')
        }
    ]
});
// Rückgabe-Handle: { id, remove() }
```

### `ctx.ui.toast(text, options)` — Status-Einblendung

```js
ctx.ui.toast('Runde 2 gestartet (+180 Credits)', {
    tone: 'info',                  // 'info' | 'warn' | 'error'
    durationMs: 3000               // 800..15000 ms (Standard: 3200)
});
```

### `ctx.ui.mount(id, element, options)` / `ctx.ui.remove(id)` / `ctx.ui.clear()`

- Mit `ctx.ui.mount('custom-panel', domElement, { position: 'top-left' })` kannst du bei Bedarf beliebige eigene HTML-Widgets einhängen — sie werden beim Stoppen trotzdem sauber aufgeräumt.
- `ctx.ui.remove('planet-card')` schließt ein bestimmtes Widget; `ctx.ui.clear()` leert das gesamte HUD.

---

## 6. Praxis-Rezepte für Spiele (z. B. Nova Celestial)

### Rezept 1: Planet oder Sternensystem sanft rotieren lassen
*Zielbindung:* Planet/Objekt im Dropdown **`Ziel`** wählen (oder per `ctx.getObject('Planet')` suchen).

```js
const SPEED_DEG = 18;

function onUpdate(ctx, dt) {
    const planet = ctx.target || ctx.getObject('Sonnensystem');
    if (planet) {
        planet.rotation.y += THREE.MathUtils.degToRad(SPEED_DEG * dt);
    }
}
```

### Rezept 2: Plus-/Minus-Zoom-Buttons (wie Google Maps)

```js
function onStart(ctx) {
    const zoom = (factor) => {
        const cam = ctx.camera;
        if (!cam) return;
        const nextPos = cam.position.clone().multiplyScalar(factor);
        const dist = nextPos.length();
        if (dist >= 10 && dist <= 160) {
            ctx.setCameraPose(nextPos);
        }
    };

    ctx.ui.bar({
        id: 'map-zoom',
        position: 'bottom',
        items: [
            { id: 'zoom-out', label: '−', onClick: () => zoom(1.22) },
            { id: 'zoom-in', label: '+', variant: 'primary', onClick: () => zoom(0.82) }
        ]
    });
}
```

### Rezept 3: Klick auf 3D-Objekt → Infokarte + Wechsel in Planeten-Großansicht

```js
function onClick(ctx, hit) {
    if (!hit?.object) {
        ctx.ui.remove('system-card');
        return;
    }

    ctx.ui.card({
        id: 'system-card',
        title: hit.name || 'Unbekanntes System',
        subtitle: 'Sektor-Scan abgeschlossen',
        position: 'right',
        rows: [
            { label: 'Koordinaten', value: `${hit.object.position.x.toFixed(0)} / ${hit.object.position.z.toFixed(0)}` },
            { label: 'Status', value: 'Unerforscht' }
        ],
        actions: [
            {
                label: 'System betreten',
                variant: 'primary',
                onClick: () => ctx.switchScene('Planetenansicht')
            }
        ]
    });
}
```

### Rezept 4: Mehrere Skripte teilen sich Daten über `ctx.state`

- **Skript 1 (`GameState`):** legt in `onStart(ctx)` globale Werte an (`ctx.state.turn = 1`, `ctx.state.credits = 1000`, `ctx.state.onTurnChange = []`).
- **Skript 2 (`Economy`):** liest und verändert `ctx.state.credits`, sobald der Spieler auf „Nächste Runde“ klickt.
- Alle Skripte derselben Szene teilen sich dieselbe `ctx.state`-Instanz; bei einem Szenenwechsel wird `ctx.state` frisch initialisiert.

### Rezept 5: Komplette Nova-Celestial-4X-HUD-Demo *(auch direkt als 1-Klick-Vorlage im Editor!)*

> **Schnellstart im Editor:** Öffne den Tab **`Scripting`** → klicke auf **`Nova Celestial 4X-HUD Demo`** (oder wähle im Vorlagen-Dropdown **`Nova Celestial: 4X-HUD & Infokarte`** → **`Vorlage`**) → klicke **`Testen`** (`Strg + Enter`). Danach kannst du direkt auf **`Runtime-Player`** umschalten oder die Szene als Android-APK exportieren!

```js
function onStart(ctx) {
    ctx.state.turn = 1;
    ctx.state.credits = 1250;
    ctx.state.research = 42;

    const topBar = ctx.ui.bar({
        id: 'top-resources',
        position: 'top',
        items: [
            { id: 'title', label: 'Nova Celestial', variant: 'accent' },
            { id: 'turn', label: 'Runde', value: String(ctx.state.turn) },
            { id: 'credits', label: 'Credits', value: String(ctx.state.credits) },
            { id: 'research', label: 'Forschung', value: '+' + ctx.state.research }
        ]
    });

    ctx.ui.bar({
        id: 'bottom-menu',
        position: 'bottom',
        items: [
            {
                id: 'galaxie',
                label: 'Galaxie',
                onClick: () => ctx.ui.toast('Galaxiekarte aktiv')
            },
            {
                id: 'flotte',
                label: 'Flotte',
                onClick: () => ctx.ui.card({
                    id: 'fleet-card',
                    title: '1. Aufklärungsflotte',
                    subtitle: 'Orbit · Einsatzbereit',
                    position: 'right',
                    rows: [
                        { label: 'Schiffe', value: '3 Scouts, 1 Kolonieschiff' },
                        { label: 'Reichweite', value: '6 Parsec' }
                    ],
                    actions: [
                        { label: 'Animation starten', variant: 'primary', onClick: () => ctx.playAnimation() }
                    ]
                })
            },
            {
                id: 'next-turn',
                label: 'Nächste Runde ▶',
                variant: 'primary',
                onClick: () => {
                    ctx.state.turn += 1;
                    ctx.state.credits += 180;
                    topBar.setValue('turn', String(ctx.state.turn));
                    topBar.setValue('credits', String(ctx.state.credits));
                    ctx.ui.toast('Runde ' + ctx.state.turn + ' gestartet (+180 Credits)');
                }
            }
        ]
    });
}

function onClick(ctx, hit) {
    if (!hit?.object) return;
    ctx.ui.card({
        id: 'selection-card',
        title: hit.name || 'Sektor-Objekt',
        subtitle: 'Ausgewähltes 3D-Objekt',
        position: 'right',
        rows: [
            { label: 'Position X', value: hit.object.position.x.toFixed(1) },
            { label: 'Position Y', value: hit.object.position.y.toFixed(1) },
            { label: 'Position Z', value: hit.object.position.z.toFixed(1) }
        ]
    });
}
```

---

## 7. Performance, Fehlerbehandlung & Best Practices

- **GPU schonen bei statischen Szenen:** Definiere `function onUpdate(ctx, dt)` nur in Skripten, die tatsächlich pro Frame etwas bewegen. Wenn eine Szene nur `onStart` und `onClick` nutzt, bleibt der `ThreeStagePlayer` im Ruhezustand bei **0 % Render-Loop-Last** und rendert nur bei Interaktion oder Kamera-Bewegung.
- **Stabile Objektnamen nutzen:** Wenn du Objekte per `ctx.getObject('Wegschild')` ansprichst, benenne sie im **Layout**- oder **Modeling**-Inspektor eindeutig (z. B. `Planet_Sol`, `Stern_Vega`). Noch robuster ist die direkte **Zielbindung** im `Ziel`-Dropdown über `ctx.target`.
- **Testen im Runtime-Player:** Schalte nach dem Programmieren kurz auf den Tab **`Runtime-Player`** um — dort läuft exakt dieselbe `ThreeStagePlayer`-Engine wie später in deiner exportierten Offline-PWA und Android-APK (inkl. Multi-Szenenwechsel via `ctx.switchScene(...)`).
- **Nicht vergessen zu speichern:** Klicke nach größeren Skript-Änderungen kurz auf **`Datei → Speichern`** (temporär im Browser) oder exportiere dein Projekt über **`Datei → Exportieren`**.
