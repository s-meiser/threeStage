const PLATFORM_META = {
    android: {
        buttonLabel: 'Android-APK bauen',
        hint: 'Baut im Hintergrund über den lokalen Docker-Builder direkt eine installierbare Android-APK (Vollbild ohne Editor-UI, komplett offline lauffähig).',
        needsAppId: true,
        needsBuilder: true
    },
    webapp: {
        buttonLabel: 'Web-App / PWA exportieren',
        hint: 'Erzeugt sofort im Browser ein eigenständiges Web-App- & Offline-PWA-ZIP (läuft auf Webspace sowie im Flugmodus auf Android & iOS).',
        needsAppId: false,
        needsBuilder: false
    },
    'ios-project': {
        buttonLabel: 'iOS Xcode-Paket bauen',
        hint: 'Erzeugt ein fertig synchronisiertes Capacitor-iOS-Projekt (.zip) für Xcode auf macOS oder GitHub Actions (Apple erlaubt .ipa-Signierung nur unter macOS).',
        needsAppId: true,
        needsBuilder: true
    }
};

/**
 * Modal workflow for 1-click native app & game export (Android APK via background Docker builder,
 * instant Offline-PWA Web-App ZIP, and iOS Xcode project ZIP) with live build progress polling.
 */
export class AppExportDialog {

    /**
     * @param {object} options Dialog DOM and session bindings.
     * @param {HTMLDialogElement | null} options.dialog Target `<dialog>` element.
     * @param {import('../Data/ProjectSession.js').ProjectSession} options.session Active project session.
     * @param {AbortSignal} options.signal Editor lifecycle abort signal.
     */
    constructor({dialog, session, signal}) {
        this.dialog = dialog;
        this.session = session;
        this.signal = signal;
        this.builderAvailable = false;
        this.availablePlatforms = new Set();
        this.busy = false;
        this.activeAbort = null;

        if (!dialog) {
            return;
        }

        this.form = dialog.querySelector('[data-app-export-form]');
        this.platformSelect = dialog.querySelector('[data-app-export-platform]');
        this.platformHint = dialog.querySelector('[data-app-export-platform-hint]');
        this.builderStatus = dialog.querySelector('[data-app-export-builder-status]');
        this.nameInput = dialog.querySelector('[data-app-export-name]');
        this.idRow = dialog.querySelector('[data-app-export-id-row]');
        this.idInput = dialog.querySelector('[data-app-export-id]');
        this.progressBox = dialog.querySelector('[data-app-export-progress-box]');
        this.stageEl = dialog.querySelector('[data-app-export-stage]');
        this.percentEl = dialog.querySelector('[data-app-export-percent]');
        this.barEl = dialog.querySelector('[data-app-export-bar]');
        this.barFillEl = dialog.querySelector('[data-app-export-bar-fill]');
        this.resultEl = dialog.querySelector('[data-app-export-result]');
        this.downloadLink = dialog.querySelector('[data-app-export-download-link]');
        this.downloadLabel = dialog.querySelector('[data-app-export-download-label]');
        this.submitBtn = dialog.querySelector('[data-app-export-submit]');
        this.submitLabel = dialog.querySelector('[data-app-export-submit-label]');

        for (const closeBtn of dialog.querySelectorAll('[data-app-export-close]')) {
            closeBtn.addEventListener('click', () => this.close(), {signal});
        }
        this.platformSelect?.addEventListener('change', () => this.syncPlatformUi(), {signal});
        this.form?.addEventListener('submit', (event) => {
            event.preventDefault();
            void this.handleSubmit();
        }, {signal});
        dialog.addEventListener('cancel', () => {
            this.activeAbort?.abort();
            this.activeAbort = null;
            this.busy = false;
        }, {signal});
    }

    /**
     * Opens the export dialog, pre-fills app metadata from the active project, and probes builder status.
     */
    async open() {
        if (!this.dialog) {
            return;
        }
        const workspace = this.session.projectWorkspace;
        const defaultName = (workspace?.name || this.session.getScene()?.templateName || 'ThreeStage App').trim();
        const slug = defaultName.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 28) || 'app';

        if (this.nameInput) {
            this.nameInput.value = defaultName;
        }
        if (this.idInput && (!this.idInput.value.trim() || this.idInput.dataset.autoDerived === 'true')) {
            this.idInput.value = `de.threestage.${slug}`;
            this.idInput.dataset.autoDerived = 'true';
        }
        this.idInput?.addEventListener('input', () => {
            this.idInput.dataset.autoDerived = 'false';
        }, {once: true});

        this.resetFeedback();
        this.syncPlatformUi();
        if (!this.dialog.open) {
            this.dialog.showModal();
        }
        await this.refreshCapabilities();
    }

    /**
     * Closes the export dialog and aborts any pending browser-side polling request.
     */
    close() {
        this.activeAbort?.abort();
        this.activeAbort = null;
        this.busy = false;
        this.setBusy(false);
        if (this.dialog?.open) {
            this.dialog.close();
        }
    }

    /**
     * Queries Symfony's `/editor/export/app/capabilities` endpoint to detect whether the local Docker builder is online.
     */
    async refreshCapabilities() {
        if (!this.builderStatus) {
            return;
        }
        this.builderStatus.textContent = 'Prüfe lokalen App-Builder…';
        this.builderStatus.dataset.state = 'checking';
        try {
            const response = await fetch('/editor/export/app/capabilities', {signal: this.signal});
            const data = response.ok ? await response.json() : null;
            this.builderAvailable = Boolean(data?.builderAvailable);
            this.availablePlatforms = new Set(Array.isArray(data?.platforms) ? data.platforms : []);
            if (this.builderAvailable) {
                this.builderStatus.textContent = 'Lokaler Docker App-Builder bereit (Android APK & iOS Xcode-Paket)';
                this.builderStatus.dataset.state = 'online';
            } else {
                this.builderStatus.textContent = 'Docker App-Builder nicht aktiv — Web-App / Offline-PWA steht direkt im Browser bereit.';
                this.builderStatus.dataset.state = 'offline';
                if (this.platformSelect && this.platformSelect.value === 'android') {
                    this.platformSelect.value = 'webapp';
                }
            }
        } catch {
            this.builderAvailable = false;
            this.availablePlatforms.clear();
            this.builderStatus.textContent = 'App-Builder nicht erreichbar — Web-App / Offline-PWA steht direkt im Browser bereit.';
            this.builderStatus.dataset.state = 'offline';
        }
        this.syncPlatformUi();
    }

    /**
     * Synchronizes hint text, App-ID visibility, and primary button state for the selected target platform.
     */
    syncPlatformUi() {
        const platform = this.platformSelect?.value || 'android';
        const meta = PLATFORM_META[platform] ?? PLATFORM_META.webapp;
        if (this.platformHint) {
            this.platformHint.textContent = meta.hint;
        }
        if (this.idRow) {
            this.idRow.hidden = !meta.needsAppId;
        }
        if (this.idInput) {
            this.idInput.required = meta.needsAppId;
        }
        if (this.submitLabel) {
            this.submitLabel.textContent = meta.buttonLabel;
        }
        if (this.submitBtn && !this.busy) {
            const blocked = meta.needsBuilder && !this.builderAvailable;
            this.submitBtn.disabled = blocked;
        }
    }

    /**
     * Runs either instant browser Web-App/PWA export or asynchronous server-side Docker APK/iOS build.
     */
    async handleSubmit() {
        if (this.busy) {
            return;
        }
        const platform = this.platformSelect?.value || 'android';
        const appName = this.nameInput?.value.trim() || 'ThreeStage App';
        const appId = this.idInput?.value.trim() || 'de.threestage.app';
        const meta = PLATFORM_META[platform] ?? PLATFORM_META.webapp;

        if (meta.needsBuilder && !this.builderAvailable) {
            this.showResult('Der lokale Docker App-Builder ist nicht erreichbar. Bitte Stack mit `docker compose up -d --build` starten.', 'error');
            return;
        }

        this.resetFeedback();
        this.setBusy(true);
        this.activeAbort = new AbortController();
        const combinedSignal = AbortSignal.any
            ? AbortSignal.any([this.signal, this.activeAbort.signal])
            : this.activeAbort.signal;

        try {
            this.setProgress(8, 'Erzeuge eigenständiges 3D-App-Bundle im Browser…');
            const zipBlob = await this.session.buildExportZipBlob('webapp', combinedSignal, {appName});

            if (platform === 'webapp') {
                this.setProgress(100, 'Web-App / Offline-PWA fertig!');
                const slug = appName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'threestage';
                this.session.projectFiles.downloadBlob(zipBlob, `${slug}-webapp-pwa.zip`);
                this.showResult('Eigenständige Web-App / Offline-PWA (.zip) heruntergeladen.', 'success');
                return;
            }

            this.setProgress(14, 'Übertrage Projekt-Bundle an lokalen App-Builder…');
            const query = new URLSearchParams({platform, appName, appId});
            const startRes = await fetch(`/editor/export/app?${query.toString()}`, {
                method: 'POST',
                headers: {'Content-Type': 'application/zip'},
                body: zipBlob,
                signal: combinedSignal
            });
            const startData = await startRes.json().catch(() => ({}));
            if (!startRes.ok || !startData.jobId) {
                throw new Error(startData.error || `Build konnte nicht gestartet werden (HTTP ${startRes.status}).`);
            }

            await this.pollBuildJob(startData.jobId, combinedSignal);
        } catch (error) {
            if (combinedSignal.aborted) {
                return;
            }
            const message = error instanceof Error ? error.message : String(error);
            this.showResult(message, 'error');
        } finally {
            this.activeAbort = null;
            this.setBusy(false);
        }
    }

    /**
     * Polls build job progress until completion and triggers automatic download of the resulting APK/ZIP.
     * @param {string} jobId Build job UUID.
     * @param {AbortSignal} signal Cancellation signal.
     */
    async pollBuildJob(jobId, signal) {
        while (!signal.aborted) {
            const res = await fetch(`/editor/export/app/${jobId}`, {signal});
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.error || `Build-Status konnte nicht abgefragt werden (HTTP ${res.status}).`);
            }

            this.setProgress(Number(data.progress) || 15, data.stage || 'Build läuft…');

            if (data.status === 'failed') {
                throw new Error(data.error || 'Der App-Build ist fehlgeschlagen.');
            }
            if (data.status === 'done') {
                const downloadUrl = `/editor/export/app/${jobId}/download`;
                const sizeText = Number.isFinite(data.sizeBytes)
                    ? ` (${(data.sizeBytes / (1024 * 1024)).toFixed(2)} MB)`
                    : '';
                const filename = data.filename || 'threestage-app.apk';

                if (this.downloadLink && this.downloadLabel) {
                    this.downloadLink.href = downloadUrl;
                    this.downloadLink.download = filename;
                    this.downloadLabel.textContent = `${filename}${sizeText} herunterladen`;
                    this.downloadLink.hidden = false;
                }

                // Trigger automatic browser download cleanly
                const anchor = document.createElement('a');
                anchor.href = downloadUrl;
                anchor.download = filename;
                anchor.click();

                this.showResult(`Fertig! ${filename}${sizeText} wurde erfolgreich gebaut.`, 'success');
                return;
            }

            await new Promise((resolve, reject) => {
                const timer = window.setTimeout(resolve, 1200);
                signal.addEventListener('abort', () => {
                    window.clearTimeout(timer);
                    reject(new DOMException('Aborted', 'AbortError'));
                }, {once: true});
            });
        }
    }

    /**
     * Updates the live progress bar and current stage text.
     * @param {number} percent Completion percentage (0–100).
     * @param {string} stage Human-readable stage description.
     */
    setProgress(percent, stage) {
        const clamped = Math.max(0, Math.min(100, Math.round(percent)));
        if (this.progressBox) {
            this.progressBox.hidden = false;
        }
        if (this.stageEl) {
            this.stageEl.textContent = stage;
        }
        if (this.percentEl) {
            this.percentEl.textContent = `${clamped} %`;
        }
        if (this.barEl) {
            this.barEl.setAttribute('aria-valuenow', String(clamped));
        }
        if (this.barFillEl) {
            this.barFillEl.style.width = `${clamped}%`;
        }
    }

    /**
     * Displays a success or error result banner inside the dialog.
     * @param {string} message Result text.
     * @param {'success' | 'error'} state Visual tone.
     */
    showResult(message, state) {
        if (!this.resultEl) {
            return;
        }
        this.resultEl.textContent = message;
        this.resultEl.dataset.state = state;
        this.resultEl.hidden = false;
    }

    /**
     * Clears previous progress and result elements before a new export run.
     */
    resetFeedback() {
        if (this.progressBox) {
            this.progressBox.hidden = true;
        }
        if (this.resultEl) {
            this.resultEl.hidden = true;
            this.resultEl.textContent = '';
            delete this.resultEl.dataset.state;
        }
        if (this.downloadLink) {
            this.downloadLink.hidden = true;
        }
    }

    /**
     * Toggles form input disabled state while a build is running.
     * @param {boolean} busy Whether an export/build job is active.
     */
    setBusy(busy) {
        this.busy = busy;
        if (this.platformSelect) {
            this.platformSelect.disabled = busy;
        }
        if (this.nameInput) {
            this.nameInput.disabled = busy;
        }
        if (this.idInput) {
            this.idInput.disabled = busy;
        }
        if (this.submitBtn) {
            this.submitBtn.disabled = busy;
        }
        if (!busy) {
            this.syncPlatformUi();
        }
    }

}
