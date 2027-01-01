import {ThreeStagePlayer} from './ThreeStagePlayer.js';

/**
 * Lightweight HUD controller for the standalone `/player` preview route.
 * Supports `?src=<url>`, `?template=<id>`, `?scene=<id>`, and `?temp=1` (live editor preview),
 * renders a compact scene switcher for multi-scene projects, and displays interaction toasts.
 */
export class PlayerDemoPage {

    /**
     * @param {HTMLElement} root Container holding `[data-player-stage]` and HUD controls.
     */
    constructor(root) {
        this.root = root;
        this.stage = root.querySelector('[data-player-stage]');
        this.titleEl = root.querySelector('[data-player-title]');
        this.backendEl = root.querySelector('[data-player-backend]');
        this.sceneSelect = root.querySelector('[data-player-scene-select]');
        this.templateSelect = root.querySelector('[data-player-template-select]');
        this.toastEl = root.querySelector('[data-player-toast]');
        this.toastTimer = null;
        this.player = null;
    }

    /**
     * Boots the standalone ThreeStagePlayer according to current URL query parameters.
     */
    start() {
        if (!this.stage) {
            return;
        }
        const params = new URLSearchParams(window.location.search);
        const src = params.get('src');
        const template = params.get('template');
        const scene = params.get('scene');
        const useTemp = params.get('temp') === '1';
        const forceWebGL = params.get('webgl') === '1';

        this.player = new ThreeStagePlayer(this.stage, {
            controls: {damping: true},
            interactive: true,
            forceWebGL
        });

        this.stage.addEventListener('threestage:ready', (event) => {
            const {projectName, sceneId, scenes, backend} = event.detail;
            if (this.titleEl) {
                this.titleEl.textContent = projectName || 'ThreeStage Player';
            }
            if (this.backendEl) {
                this.backendEl.textContent = String(backend || 'webgl2').toUpperCase();
            }
            this.syncSceneOptions(scenes, sceneId);
            this.syncHostBackdrop();
        });

        this.stage.addEventListener('threestage:scenechange', (event) => {
            const {sceneId, sceneName} = event.detail;
            if (this.sceneSelect) {
                this.sceneSelect.value = sceneId;
            }
            this.syncHostBackdrop();
            this.showToast(`Szene gewechselt: ${sceneName}`);
        });

        this.stage.addEventListener('threestage:interact', (event) => {
            const {action, target, label, objectName} = event.detail;
            this.showToast(`Interaktion [${action}]: ${label || objectName || target}`);
        });

        this.stage.addEventListener('threestage:error', (event) => {
            this.showToast(event.detail?.message || 'Szene konnte nicht geladen werden.');
        });

        this.sceneSelect?.addEventListener('change', () => {
            if (this.sceneSelect.value) {
                void this.player.switchScene(this.sceneSelect.value);
            }
        });

        this.templateSelect?.addEventListener('change', () => {
            const value = this.templateSelect.value;
            if (!value) {
                return;
            }
            if (value === '__temp__') {
                void this.player.loadTempProject().catch((error) => this.player.emitError(error));
            } else {
                void this.player.load(value).catch((error) => this.player.emitError(error));
            }
        });

        if (useTemp) {
            if (this.templateSelect) {
                this.templateSelect.value = '__temp__';
            }
            void this.player.loadTempProject(scene).catch(() => {
                this.showToast('Kein gespeichertes Projekt gefunden — lade Weltraum-Vorlage.');
                if (this.templateSelect) {
                    this.templateSelect.value = 'space';
                }
                void this.player.load('space');
            });
        } else if (src) {
            if (this.templateSelect && [...this.templateSelect.options].some((opt) => opt.value === src)) {
                this.templateSelect.value = src;
            }
            void this.player.load(src, scene).catch((error) => this.player.emitError(error));
        } else {
            const initialTemplate = template || 'space';
            if (this.templateSelect) {
                this.templateSelect.value = initialTemplate;
            }
            void this.player.load(initialTemplate, scene).catch((error) => this.player.emitError(error));
        }
    }

    /**
     * Populates the multi-scene selector dropdown when a project contains multiple scenes.
     * @param {Array<{id: string, name: string}>} scenes Available scenes.
     * @param {string} activeId Currently active scene ID.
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
     * Matches the demo container backdrop to active fog when a scene uses a transparent canvas (e.g. Waldweg).
     */
    syncHostBackdrop() {
        const liveScene = this.player?.scene;
        if (!liveScene) {
            return;
        }
        if (liveScene.scene?.background === null && liveScene.scene?.fog?.color) {
            this.root.style.background = `#${liveScene.scene.fog.color.getHexString()}`;
            return;
        }
        this.root.style.background = liveScene.terrainType === 'none' ? '#04070f' : '#1b212c';
    }

    /**
     * Displays a brief status toast in the bottom corner of the player viewport.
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

}
