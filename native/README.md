# ThreeStage — Nativer App- & Spiel-Export (Android `.apk`, iOS & Offline-PWA)

Dieses isolierte Node.js-Verzeichnis verpackt exportierte ThreeStage-Projekte über **Capacitor 7** in echte mobile Apps — komplett ohne lokale Android-Studio-Installation.

## 1. Einmaliges Setup

```bash
cd native
npm install
```

## 2. Export aus dem ThreeStage-Editor als Android `.apk` bauen

1. Im ThreeStage-Editor (`http://localhost:5547/`) wählen:
   **Datei → Exportieren → Als Web-App / Offline-PWA (ZIP)**
2. Anschließend lokal mit Docker die `.apk` bauen:

```bash
node native/build-app.mjs \
  --zip ~/Downloads/mein-projekt-webapp-pwa.zip \
  --name "Nova Celestial" \
  --id de.smeiser.novacelestial \
  --platform android \
  --docker
```

Die fertige APK landet in `native/dist/nova-celestial-debug.apk`.

### Schneller Test einer eingebauten Vorlage (ohne Editor-ZIP)

```bash
cd native
npm run build:apk:space
# oder:
npm run build:apk:waldweg
```

## 3. Auf dem Android-Smartphone testen

- **Per USB (`adb`):** USB-Debugging am Smartphone aktivieren und `--install` anhängen oder direkt:
  ```bash
  adb install -r native/dist/three-stage-space-debug.apk
  ```
- **Per Datei-Kopie:** Die `.apk` aus `native/dist/` aufs Smartphone kopieren und dort antippen („Aus unbekannter Quelle installieren“ einmalig erlauben).

## 4. iOS (iPhone / iPad)

Apple erfordert für signierte `.ipa`-Dateien macOS/Xcode:
- **Lokal auf einem Mac:** `node native/build-app.mjs --zip ... --platform ios` und danach `cd native && npx cap open ios`.
- **Ohne Mac (GitHub Actions):** Der vorbereitete Workflow `.github/workflows/build-mobile.yml` baut auf Knopfdruck (`workflow_dispatch`) sowohl die Android-APK (`ubuntu-latest`) als auch die iOS-App (`macos-latest`).
- **Sofortiger Offline-Test auf iPhone ohne Xcode:** Das exportierte `*-webapp-pwa.zip` über HTTPS/localhost öffnen und in Safari **Teilen → Zum Home-Bildschirm** wählen (dank `manifest.webmanifest` + `sw.js` vollständig flugmodusfähig).
