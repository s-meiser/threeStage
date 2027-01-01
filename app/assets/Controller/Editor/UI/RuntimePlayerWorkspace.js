import {ThreeStagePlayer} from '../../../Player/ThreeStagePlayer.js';

/**
 * Manages the embedded `Runtime-Player` workspace tab inside the ThreeStage Editor.
 * Mounts a live standalone ThreeStagePlayer instance fed from the active in-memory project
 * whenever the tab is selected, and cleanly disposes all GPU resources when leaving the tab
 * so only one active GPU renderer runs at a time.
 */
export class RuntimePlayerWorkspace {

    /**
     * @param {object} options Workspace bindings.
     * @param {HTMLElement} options.host Root editor element.
     * @param {() => object | null} options.captureProjectDocument Captures current live editor project payload.
     * @param {() => void} options.onOpenExternal Opens `/player?temp=1` in a separate browser tab.
     * @param {AbortSignal} options.signal Editor lifecycle abort signal.
     */
    constructor({host, captureProjectDocument, onOpenExternal, signal}) {
        this.root = host.querySelector('[data-runtime-player-workspace]');
        this.stage = this.root?.querySelector('[data-runtime-player-stage]') ?? null;
        this.titleEl = this.root?.querySelector('[data-runtime-player-title]') ?? null;
        this.backendEl = this.root?.querySelector('[data-runtime-player-backend]') ?? null;
        this.sceneSelect = this.root?.querySelector('[data-runtime-player-scene]') ?? null;
        this.reloadBtn = this.root?.querySelector('[data-runtime-player-reload]') ?? null;
        this.externalBtn = this.root?.querySelector('[data-runtime-player-external]') ?? null;
        this.toastEl = this.root?.querySelector('[data-runtime-player-toast]') ?? null;

        this.captureProjectDocument = captureProjectDocument;
        this.onOpenExternal = onOpenExternal;
        this.active = false;
        this.player = null;
        this.toastTimer = null;

        this.sceneSelect?.addEventListener('change', () => {
            if (this.sceneSelect.value && this.player) {
                void this.player.switchScene(this.sceneSelect.value);
            }
        }, {signal});

        this.reloadBtn?.addEventListener('click', () => {
            if (this.active) {
                void this.mountLivePreview();
            }
        }, {signal});

        this.externalBtn?.addEventListener('click', () => {
            this.onOpenExternal?.();
        }, {signal});

        this.stage?.addEventListener('threestage:ready', (event) => {
            const {projectName, sceneId, scenes, backend} = event.detail;
            if (this.titleEl) {
                this.titleEl.textContent = projectName || 'Runtime-Player';
            }
            if (this.backendEl) {
                this.backendEl.textContent = String(backend || 'webgl2').toUpperCase();
            }
            this.syncSceneOptions(scenes, sceneId);
            this.syncBackdrop();
        }, {signal});

        this.stage?.addEventListener('threestage:scenechange', (event) => {
            const {sceneId, sceneName} = event.detail;
            if (this.sceneSelect) {
                this.sceneSelect.value = sceneId;
            }
            this.syncBackdrop();
            this.showToast(`Szene gewechselt: ${sceneName}`);
        }, {signal});

        this.stage?.addEventListener('threestage:interact', (event) => {
            const {action, target, label, objectName} = event.detail;
            this.showToast(`Interaktion [${action}]: ${label || objectName || target}`);
        }, {signal});

        this.stage?.addEventListener('threestage:error', (event) => {
            this.showToast(event.detail?.message || 'Vorschau konnte nicht geladen werden.');
        }, {signal});
    }

    /**
     * Activates or deactivates the inline Runtime-Player view, mounting or disposing the GPU player cleanly.
     * @param {boolean} active Whether the Runtime-Player workspace is active.
     */
    setActive(active) {
        const next = Boolean(active);
        if (this.active === next) {
            return;
        }
        this.active = next;
        if (!this.root) {
            return;
        }
        this.root.hidden = !next;
        if (next) {
            void this.mountLivePreview();
        } else {
            this.disposePlayer();
        }
    }

    /**
     * Captures the live in-memory editor project and boots a fresh ThreeStagePlayer instance inside the tab.
     */
    async mountLivePreview() {
        if (!this.stage || !this.active) {
            return;
        }
        this.disposePlayer();
        const documentPayload = this.captureProjectDocument?.();
        if (!documentPayload) {
            this.showToast('Kein aktives Projekt für die Vorschau gefunden.');
            return;
        }

        if (this.backendEl) {
            this.backendEl.textContent = '…';
        }
        const player = new ThreeStagePlayer(this.stage, {
            controls: {damping: true},
            interactive: true,
            idleFps: 30
        });
        this.player = player;
        try {
            await player.loadDocument(documentPayload);
        } catch (error) {
            if (this.player === player) {
                player.emitError(error);
            }
        }
    }

    /**
     * Updates the inline backdrop color when a scene renders with a transparent canvas (e.g. Waldweg fog).
     */
    syncBackdrop() {
        if (!this.root || !this.player?.scene) {
            return;
        }
        const liveScene = this.player.scene;
        if (liveScene.scene?.background === null && liveScene.scene?.fog?.color) {
            this.root.style.background = `#${liveScene.scene.fog.color.getHexString()}`;
            return;
        }
        this.root.style.background = liveScene.terrainType === 'none' ? '#04070f' : '#1b212c';
    }

    /**
     * Populates the multi-scene switcher dropdown when the active project contains multiple scenes.
     * @param {Array<{id: string, name: string}>} scenes Available project scenes.
     * @param {string} activeId Active scene ID.
     */
    syncSceneOptions(scenes, activeId) {
        if (!this.sceneSelect) {
            return;
        }
        this.sceneSelect.replaceChildren();
        for (const entry of scenes ?? []) {
            const option = document.createElement('option');
            option.value = entry.id;
            option.textContent = entry.name;
            option.selected = entry.id === activeId;
            this.sceneSelect.append(option);
        }
        this.sceneSelect.hidden = (scenes?.length ?? 0) <= 1;
    }

    /**
     * Shows a brief status toast inside the inline player workspace.
     * @param {string} message Human-readable status text.
     */
    showToast(message) {
        if (!this.toastEl) {
            return;
        }
        this.toastEl.textContent = message;
        this.toastEl.hidden = false;
        window.clearTimeout(this.toastTimer);
        this.toastTimer = window.setTimeout(() => {
            if (this.toastEl) {
                this.toastEl.hidden = true;
            }
        }, 3200);
    }

    /**
     * Disposes the embedded ThreeStagePlayer instance and releases all GPU resources.
     */
    disposePlayer() {
        if (this.player) {
            this.player.dispose();
            this.player = null;
        }
        if (this.stage) {
            this.stage.replaceChildren();
        }
        window.clearTimeout(this.toastTimer);
        if (this.toastEl) {
            this.toastEl.hidden = true;
        }
    }

    /**
     * Full cleanup called when the Editor itself is disposed.
     */
    dispose() {
        this.active = false;
        this.disposePlayer();
    }

}
