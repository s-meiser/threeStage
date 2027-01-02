import {AnimationStore} from './Animation/AnimationStore.js';
import {InputControls} from './Controls/InputControls.js';
import {PlacementControls} from './Controls/PlacementControls.js';
import {DEFAULT_CAMERA_POSE, HOVER_OUTLINE_COLOR} from './Data/Constants.js';
import {ProjectSession} from './Data/ProjectSession.js';
import {SceneGroups} from './Data/SceneGroups.js';
import {SceneObjects} from './Data/SceneObjects.js';
import {CameraPanel} from './Panels/CameraPanel.js';
import {DefaultOrbitControls} from './Scenes/DefaultOrbitControls.js';
import {EmptyScene} from './Scenes/EmptyScene.js';
import {ScriptStore} from './Scripting/ScriptStore.js';
import {TemplateRegistry} from './Templates/TemplateRegistry.js';
import {Terrain} from './Terrain/Terrain.js';
import {TerrainOperations} from './Terrain/TerrainOperations.js';
import {AppExportDialog} from './UI/AppExportDialog.js';
import {KeyboardOverlay} from './UI/KeyboardOverlay.js';
import {MenuBar} from './UI/MenuBar.js';
import {ProjectBridgeDialog} from './UI/ProjectBridgeDialog.js';
import {ProjectPanel} from './UI/ProjectPanel.js';
import {Sidebar} from './UI/Sidebar.js';
import {WorkspaceManager} from './UI/WorkspaceManager.js';
import {InstanceOutline} from './Viewport/InstanceOutline.js';
import {PlacementPreview} from './Viewport/PlacementPreview.js';
import {MarkerWorld} from './World/MarkerWorld.js';

/**
 * @typedef {object} EditorElements
 * @property {HTMLElement} viewport Container for the WebGL canvas.
 * @property {HTMLElement} sidebar Sidebar containing the editor tools.
 * @property {HTMLElement} cameraPanel Camera controls rendered by Twig.
 * @property {HTMLElement} menu Menu bar rendered by Twig.
 */

export class SceneEditor {
    /** @type {number | null} */
    frame = null;
    objects = new SceneObjects();
    terrainOperations = new TerrainOperations();
    terrainManager = new Terrain();
    templateRegistry = new TemplateRegistry();
    animationStore = new AnimationStore();
    scriptStore = new ScriptStore();

    /**
     * Initializes the editor container and starts loading the initial scene.
     */
    constructor(host, elements) {
        this.host = host;
        this.elements = elements;
        this.viewport = elements.viewport;
        this.mobile = matchMedia('(max-width: 780px)');
        this.session = new ProjectSession({
            getScene: () => this.scene,
            getControls: () => this.controls,
            getCameraPanel: () => this.cameraPanel,
            getGroups: () => this.groups,
            objects: this.objects,
            terrainOperations: this.terrainOperations,
            animationStore: this.animationStore,
            scriptStore: this.scriptStore,
            getWorkspace: () => this.workspace,
            getPlacement: () => this.placement,
            getMenuBar: () => this.menuBar,
            onUpdateMarkers: this.updateMarkers,
            onRedraw: this.redraw
        });
        void this.loadScene();
    }

    /**
     * Orchestrates scene loading, temporary save restoration, camera, panels, controls, and menu bar.
     */
    async loadScene() {
        try {
            this.scene = new EmptyScene(this.viewport);
            const {signal} = this.scene.loading;

            const backend = await this.scene.initRenderer();
            signal.throwIfAborted();
            this.host.dataset.renderBackend = backend;
            this.initViewport(signal);

            const savedProject = this.session.readTemporaryProject();
            let activeEntry = null;
            if (savedProject) {
                activeEntry = this.session.projectWorkspace.loadFromDocument(savedProject);
            } else {
                this.session.projectWorkspace.reset({
                    name: 'Neues Projekt',
                    templateId: 'empty',
                    sceneName: 'Hauptszene',
                    terrainType: 'flat'
                });
                activeEntry = this.session.projectWorkspace.getActiveScene();
            }

            const initialTemplateId = activeEntry?.templateId
                && this.templateRegistry.get(activeEntry.templateId)
                ? activeEntry.templateId
                : 'empty';

            const loaded = await this.scene.loadTemplate(initialTemplateId);
            signal.throwIfAborted();

            this.initCamera();
            this.initPanels(signal);
            this.initControls(signal);
            this.initMenuBar(signal);

            if (activeEntry?.snapshot) {
                await this.session.applyImportedDocument(activeEntry.snapshot, () => !signal.aborted);
            } else if (loaded?.editorData) {
                await this.session.applyEditorSection(loaded.editorData, () => !signal.aborted);
            }
            signal.throwIfAborted();

            this.workspace.refresh();
            this.projectPanel?.refresh();
            this.session.resetHistory();
            this.host.dataset.sceneReady = '';
            this.render();
            if (this.scene?.hasActiveAnimation) {
                this.schedule();
            }
        } catch (error) {
            this.handleLoadError(error);
        }
    }

    /**
     * Connects GPU device/context loss handling and container resize observation to the viewport.
     */
    initViewport(signal) {
        const {renderer} = this.scene;
        const canvas = renderer.domElement;
        renderer.onDeviceLost = (info) => {
            if (!signal.aborted && info?.reason !== 'destroyed') {
                console.warn('GPU-Gerät wurde getrennt.', info);
                this.dispose();
            }
        };
        canvas.addEventListener('webglcontextlost', (event) => {
            event.preventDefault();
            this.dispose();
        }, {signal, once: true});

        this.resizeObserver = new ResizeObserver(this.schedule);
        this.resizeObserver.observe(this.viewport);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && this.scene?.hasActiveAnimation) {
                this.schedule();
            }
        }, {signal});
    }

    /**
     * Sets up Three.js OrbitControls for the scene camera.
     */
    initCamera() {
        const canvas = this.scene.renderer.domElement;
        this.controls = new DefaultOrbitControls(this.scene.camera, canvas, this.schedule).setOrbitControls();
    }

    /**
     * Initializes custom scene groups, viewport gizmos, right sidebar, camera inspector, and workspace manager.
     */
    initPanels(signal) {
        const {sidebar, cameraPanel, menu} = this.elements;

        this.groups = new SceneGroups(this.scene.scene);

        const accent = getComputedStyle(this.host).getPropertyValue('--editor-accent').trim() || '#8ed8f5';
        this.instanceOutline = new InstanceOutline(this.scene.scene, this.scene.scatter, accent);
        this.hoverOutline = new InstanceOutline(this.scene.scene, this.scene.scatter, HOVER_OUTLINE_COLOR, 999998);
        this.placementPreview = new PlacementPreview(this.scene.scene, accent);
        this.markers = new MarkerWorld(this.scene.scene, this.groups);

        this.cameraPanel = new CameraPanel(cameraPanel, this.scene.camera.object, this.controls, this.schedule, signal);
        this.session.restoreProjectCamera();

        this.sidebarTools = new Sidebar(sidebar, this.scene, this.handleSceneEdit, this.mobile.matches, signal, {
            groups: this.groups,
            objects: this.objects,
            onHierarchyChange: () => {
                this.markers?.update(this.objects.records, this.workspace?.selectedMarkerId);
                this.workspace?.syncHierarchy();
                this.session.recordHistory();
                this.redraw();
            }
        });

        this.projectPanel = new ProjectPanel({
            sidebar,
            menu,
            projectWorkspace: this.session.projectWorkspace,
            templateRegistry: this.templateRegistry,
            onSwitchScene: (sceneId) => {
                void this.switchProjectScene(sceneId, signal);
            },
            onAddScene: (options) => {
                void this.addProjectScene(options, signal);
            },
            onDuplicateScene: (sceneId) => {
                void this.duplicateProjectScene(sceneId, signal);
            },
            onRemoveScene: (sceneId) => {
                void this.removeProjectScene(sceneId, signal);
            },
            onProjectMetaChange: () => {
                this.projectPanel?.refresh();
            },
            signal
        });

        this.workspace = new WorkspaceManager({
            host: this.host,
            viewport: this.viewport,
            menu,
            sidebar,
            sidebarTools: this.sidebarTools,
            objects: this.objects,
            groups: this.groups,
            terrain: this.terrainOperations,
            scene: this.scene,
            mobile: this.mobile,
            animationStore: this.animationStore,
            scriptStore: this.scriptStore,
            getAnimationContext: () => ({
                scene: this.scene,
                controls: this.controls,
                groups: this.groups,
                markers: this.markers,
                cameraPanel: this.cameraPanel
            }),
            onAnimationSceneMutated: this.redraw,
            onAnimationStoreChange: () => {
                this.session.recordHistory();
            },
            onScriptStoreChange: () => {
                this.session.recordHistory();
            },
            onSwitchProjectScene: (sceneIdOrName) => {
                const match = this.session.projectWorkspace.listScenes().find(
                    (entry) => entry.id === sceneIdOrName
                        || entry.name.toLowerCase() === String(sceneIdOrName ?? '').toLowerCase()
                );
                if (match) {
                    void this.switchProjectScene(match.id, signal);
                    return true;
                }
                return false;
            },
            captureProjectDocument: () => {
                this.session.syncActiveSceneSnapshot();
                return this.session.projectWorkspace.toDocument();
            },
            onOpenExternalPlayer: () => {
                void this.session.saveTemporaryProject(signal).finally(() => {
                    window.open('/player?temp=1', '_blank', 'noopener,noreferrer');
                });
            },
            onWorkspaceChange: (workspace) => {
                if (workspace !== 'runtime-player') {
                    this.schedule();
                }
            },
            onMarkerEdit: this.updateMarkers,
            onTerrainEdit: this.updateTerrainMesh,
            onInstanceEdit: this.handleSceneEdit,
            onInstanceSelect: this.schedule,
            onModelTreeChange: () => this.session.recordHistory(),
            onCancelPlacement: () => this.placement?.finish(),
            signal
        });
    }

    /**
     * Initializes custom editor input handlers (WASD keyboard navigation, viewport placement, and undo/redo shortcuts).
     */
    initControls(signal) {
        this.input = new InputControls(this.controls, this.schedule, signal);
        this.placement = new PlacementControls({
            viewport: this.viewport,
            trail: this.scene,
            orbit: this.controls,
            modeling: this.workspace.modeling,
            markers: this.markers,
            preview: this.placementPreview,
            onHoverChange: this.schedule,
            onDragCommit: () => this.session.recordHistory(),
            onRequestTerrainMaterial: () => this.workspace.focusTerrainMaterial(),
            signal
        });
        window.addEventListener('keydown', this.session.handleHistoryShortcut, {signal});
    }

    /**
     * Populates the template submenu and connects all top menu bar actions.
     */
    initMenuBar(signal) {
        const {menu} = this.elements;
        const fileInput = menu.querySelector('[data-editor-action="open-project"]');
        this.undoButton = menu.querySelector('[data-editor-action="undo"]');
        this.redoButton = menu.querySelector('[data-editor-action="redo"]');
        this.session.history.onChange = () => this.updateHistoryButtons();
        this.updateHistoryButtons();
        this.populateTemplateMenu(menu);

        this.keyboardOverlay = new KeyboardOverlay({
            dialog: this.host.querySelector('[data-keyboard-overlay]'),
            signal
        });
        this.appExportDialog = new AppExportDialog({
            dialog: this.host.querySelector('[data-app-export-dialog]'),
            session: this.session,
            signal
        });
        this.projectBridgeDialog = new ProjectBridgeDialog({
            host: this.host,
            getActiveBridge: () => this.session.projectWorkspace.bridge,
            onConnect: async (slug, options = {}) => {
                const {entry, manifest, createdInitialScene} = await this.session.connectBridgeProject(slug, options, signal);
                if (entry && !signal.aborted) {
                    await this.loadSceneEntry(entry, signal);
                }
                this.projectPanel?.refresh();
                this.menuBar?.showStatus(
                    createdInitialScene
                        ? `Bridge-Projekt „${manifest?.name || slug}“ verbunden & scenes/project.json angelegt.`
                        : `Bridge-Projekt „${manifest?.name || slug}“ geladen.`
                );
            },
            onDisconnect: () => {
                this.session.disconnectBridgeProject();
                this.projectPanel?.refresh();
                this.menuBar?.showStatus('Bridge-Verbindung getrennt.');
            },
            signal
        });
        this.menuBar = new MenuBar(menu, {
            'new-project': async () => {
                this.session.clearTemporaryProject();
                this.session.projectWorkspace.reset({
                    name: 'Neues Projekt',
                    templateId: 'empty',
                    sceneName: 'Hauptszene',
                    terrainType: 'flat'
                });
                await this.activateTemplate('empty', signal);
                this.projectPanel?.refresh();
                return 'Neues leeres Projekt gestartet.';
            },
            'load-template': async (button) => {
                this.session.clearTemporaryProject();
                const templateId = button.dataset.templateId;
                const entry = this.templateRegistry.get(templateId);
                this.session.projectWorkspace.reset({
                    name: entry?.label ?? 'Neues Projekt',
                    templateId,
                    sceneName: entry?.label ?? 'Hauptszene',
                    terrainType: templateId === 'space' ? 'none' : (templateId === 'waldweg' ? 'waldweg' : 'flat')
                });
                const label = await this.activateTemplate(templateId, signal);
                this.projectPanel?.refresh();
                return label ? `Vorlage „${label}“ geladen.` : undefined;
            },
            'open-project-bridge': () => { this.projectBridgeDialog?.open(); },
            'save-temp-project': () => this.session.saveTemporaryProject(signal),
            'preview-player': async () => {
                const status = await this.session.saveTemporaryProject(signal);
                window.open('/player?temp=1', '_blank', 'noopener,noreferrer');
                return status;
            },
            'open-app-export': () => { void this.appExportDialog?.open(); },
            'export-project': (button) => this.session.exportProjectZip(button, signal, 'web'),
            'export-project-webapp': (button) => this.session.exportProjectZip(button, signal, 'webapp'),
            'export-project-web': (button) => this.session.exportProjectZip(button, signal, 'web'),
            'export-project-hq': (button) => this.session.exportProjectZip(button, signal, 'hq'),
            'save-project': () => this.session.saveProject(),
            'export-terrain': (button) => this.session.saveTerrain(button, signal),
            'choose-project': () => fileInput?.click(),
            'open-project': async () => {
                const result = await this.session.openProject(fileInput, signal);
                if (result?.multiSceneEntry && !signal.aborted) {
                    await this.loadSceneEntry(result.multiSceneEntry, signal);
                    this.projectPanel?.refresh();
                    return result.message;
                }
                if (typeof result === 'string' && !signal.aborted) {
                    this.placement?.finish();
                    this.workspace.refresh();
                    this.projectPanel?.refresh();
                    this.session.resetHistory();
                    return result;
                }
                return undefined;
            },
            'undo': () => this.session.undo(),
            'redo': () => this.session.redo(),
            'switch-workspace': (button) => this.workspace.switchWorkspace(button.dataset.workspace),
            'toggle-panel': (button) => this.workspace.togglePanel(button.dataset.editorPanel),
            'open-project-panel': () => this.workspace.togglePanel('project'),
            'open-shortcuts': () => { this.keyboardOverlay?.toggle(); }
        }, signal);
    }

    /**
     * Renders registered template entries into the Datei -> Neu aus Vorlage submenu.
     */
    populateTemplateMenu(menu) {
        const list = menu.querySelector('[data-editor-template-list]');
        if (!list) {
            return;
        }
        const items = this.templateRegistry.list().map(({id, label, description}) => {
            const li = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.editorAction = 'load-template';
            button.dataset.templateId = id;
            button.title = description;

            const title = document.createElement('span');
            title.className = 'editor-menu-bar__item-label';
            title.textContent = label;
            button.append(title);

            if (description) {
                const subtitle = document.createElement('small');
                subtitle.className = 'editor-menu-bar__item-description';
                subtitle.textContent = description;
                button.append(subtitle);
            }

            li.append(button);
            return li;
        });
        list.replaceChildren(...items);
    }

    /**
     * Loads and activates a registered template, resetting editor groups, markers, and camera state.
     */
    async activateTemplate(templateId, signal) {
        const request = {};
        this.templateRequest = request;
        const isCurrent = () => !signal.aborted && this.templateRequest === request;

        this.placement?.finish();
        const loaded = await this.scene.loadTemplate(templateId, isCurrent);
        if (!loaded || !isCurrent()) {
            return null;
        }

        this.instanceOutline?.setWorld(this.scene.scatter);
        this.hoverOutline?.setWorld(this.scene.scatter);
        this.groups?.replace([]);
        this.objects.replace([]);
        this.terrainOperations.replace([]);
        this.animationStore.reset();
        this.scriptStore.reset();

        if (loaded.editorData) {
            await this.session.applyEditorSection(loaded.editorData, isCurrent);
            if (!isCurrent()) {
                return null;
            }
        } else {
            this.updateMarkers();
        }

        if (this.scene.projectCamera) {
            this.session.restoreProjectCamera();
        } else {
            this.resetDefaultCamera();
        }

        this.workspace.switchWorkspace('layout');
        this.workspace.refresh();
        this.session.resetHistory();
        this.redraw();
        return loaded.manifest.name ?? templateId;
    }

    /**
     * Loads a scene entry from the active ProjectWorkspace, hydrating its stored snapshot when present.
     * @param {{id: string, name: string, templateId: string, terrainType: string, snapshot: object | null}} entry Target scene entry.
     * @param {AbortSignal} signal Editor lifecycle abort signal.
     * @returns {Promise<boolean>}
     */
    async loadSceneEntry(entry, signal) {
        if (!entry) {
            return false;
        }
        const templateId = this.templateRegistry.get(entry.templateId) ? entry.templateId : 'empty';
        const request = {};
        this.templateRequest = request;
        const isCurrent = () => !signal.aborted && this.templateRequest === request;

        this.placement?.finish();
        const loaded = await this.scene.loadTemplate(templateId, isCurrent);
        if (!loaded || !isCurrent()) {
            return false;
        }

        this.instanceOutline?.setWorld(this.scene.scatter);
        this.hoverOutline?.setWorld(this.scene.scatter);
        this.groups?.replace([]);
        this.objects.replace([]);
        this.terrainOperations.replace([]);
        this.animationStore.reset();
        this.scriptStore.reset();

        if (entry.snapshot) {
            await this.session.applyImportedDocument(entry.snapshot, isCurrent);
            if (!isCurrent()) {
                return false;
            }
        } else if (loaded.editorData) {
            await this.session.applyEditorSection(loaded.editorData, isCurrent);
            if (!isCurrent()) {
                return false;
            }
        } else {
            this.updateMarkers();
        }

        if (!entry.snapshot) {
            if (this.scene.projectCamera) {
                this.session.restoreProjectCamera();
            } else {
                this.resetDefaultCamera();
            }
        }

        this.workspace.refresh();
        this.projectPanel?.refresh();
        this.session.resetHistory();
        this.redraw();
        return true;
    }

    /**
     * Persists the active scene snapshot and switches the editor to another scene in the project.
     * @param {string} sceneId Target scene identifier.
     * @param {AbortSignal} signal Editor lifecycle abort signal.
     */
    async switchProjectScene(sceneId, signal) {
        if (sceneId === this.session.projectWorkspace.activeSceneId) {
            return;
        }
        this.session.syncActiveSceneSnapshot();
        const entry = this.session.projectWorkspace.setActiveSceneId(sceneId);
        if (!entry) {
            return;
        }
        if (await this.loadSceneEntry(entry, signal)) {
            this.menuBar?.showStatus(`Szene „${entry.name}“ geöffnet.`);
        }
    }

    /**
     * Creates a new scene inside the active project and immediately switches to it.
     * @param {{name: string, templateId: string}} options New scene configuration.
     * @param {AbortSignal} signal Editor lifecycle abort signal.
     */
    async addProjectScene({name, templateId}, signal) {
        this.session.syncActiveSceneSnapshot();
        const tpl = this.templateRegistry.get(templateId);
        const entry = this.session.projectWorkspace.addScene({
            name: name || tpl?.label || 'Neue Szene',
            templateId: tpl ? templateId : 'empty'
        });
        this.session.projectWorkspace.setActiveSceneId(entry.id);
        if (await this.loadSceneEntry(entry, signal)) {
            this.session.syncActiveSceneSnapshot();
            this.menuBar?.showStatus(`Szene „${entry.name}“ angelegt.`);
        }
    }

    /**
     * Duplicates an existing project scene (including its stored state) and activates the copy.
     * @param {string} sceneId Source scene identifier.
     * @param {AbortSignal} signal Editor lifecycle abort signal.
     */
    async duplicateProjectScene(sceneId, signal) {
        this.session.syncActiveSceneSnapshot();
        const copy = this.session.projectWorkspace.duplicateScene(sceneId);
        if (!copy) {
            return;
        }
        this.session.projectWorkspace.setActiveSceneId(copy.id);
        if (await this.loadSceneEntry(copy, signal)) {
            this.menuBar?.showStatus(`Szene „${copy.name}“ dupliziert.`);
        }
    }

    /**
     * Removes a scene from the active project and falls back to a neighboring scene if it was active.
     * @param {string} sceneId Scene identifier to delete.
     * @param {AbortSignal} signal Editor lifecycle abort signal.
     */
    async removeProjectScene(sceneId, signal) {
        const wasActive = this.session.projectWorkspace.activeSceneId === sceneId;
        const {removed, nextActiveSceneId} = this.session.projectWorkspace.removeScene(sceneId);
        if (!removed) {
            return;
        }
        if (wasActive) {
            await this.loadSceneEntry(this.session.projectWorkspace.getScene(nextActiveSceneId), signal);
        }
        this.projectPanel?.refresh();
        this.menuBar?.showStatus('Szene aus dem Projekt entfernt.');
    }

    /**
     * Restores the default editor camera pose when a template defines no custom camera.
     */
    resetDefaultCamera() {
        this.cameraPanel?.restore({
            position: DEFAULT_CAMERA_POSE.position,
            target: DEFAULT_CAMERA_POSE.target,
            projection: {
                fov: 44,
                aspect: this.scene.camera.object.aspect || 1,
                near: .1,
                far: 120,
                zoom: 1
            }
        }, {});
    }

    /**
     * Marks all light shadow maps dirty and schedules a render frame.
     */
    redraw = () => {
        this.scene.markShadowsDirty();
        this.schedule();
    };

    /**
     * Records a history step after a scene or property edit and schedules a redraw.
     */
    handleSceneEdit = () => {
        this.session.recordHistory();
        this.redraw();
    };

    /**
     * Synchronizes 3D waypoint markers and updates the layer tree if parenting/membership changed.
     */
    updateMarkers = () => {
        const structureChanged = this.markers?.update(this.objects.records, this.workspace?.selectedMarkerId);
        if (structureChanged) {
            this.sidebarTools?.rebuildTree();
        }
        this.session.recordHistory();
        this.redraw();
    };

    /**
     * Recomputes terrain vertex heights from active terrain operations.
     */
    updateTerrainMesh = () => {
        if (!this.scene.terrain) {
            return;
        }
        this.terrainManager.updateTerrain(this.scene.terrain, this.terrainOperations.records.values());
        this.scene.conformToTerrain();
        this.session.recordHistory();
        this.redraw();
    };

    /**
     * Synchronizes the enabled/disabled state of the Bearbeiten undo/redo menu buttons.
     */
    updateHistoryButtons() {
        if (this.undoButton) {
            this.undoButton.disabled = !this.session.history.canUndo;
        }
        if (this.redoButton) {
            this.redoButton.disabled = !this.session.history.canRedo;
        }
    }

    /**
     * Cleans up and logs an error if scene loading fails before abort.
     */
    handleLoadError(error) {
        if (!this.scene?.loading.signal.aborted) {
            this.dispose();
            console.warn('3D-Editor konnte nicht geladen werden.', error);
        }
    }

    /**
     * Batches camera and size changes into one animation frame.
     * Pauses the editor renderer completely while the inline Runtime-Player tab is active so
     * only one GPU context renders at a time, and throttles passive idle animations to ~30 FPS.
     */
    schedule = () => {
        if (this.workspace?.isRuntimePlayerActive) {
            return;
        }
        if (this.idleTimer !== null && this.idleTimer !== undefined) {
            window.clearTimeout(this.idleTimer);
            this.idleTimer = null;
        }
        this.frame ??= requestAnimationFrame((time) => {
            this.frame = null;
            if (this.workspace?.isRuntimePlayerActive) {
                return;
            }
            this.input?.update(time);
            this.scene?.updateAnimation?.(time * 0.001);
            this.render();
            if (this.input?.active) {
                this.schedule();
            } else if (this.scene?.hasActiveAnimation && !document.hidden) {
                this.idleTimer = window.setTimeout(() => {
                    this.idleTimer = null;
                    this.schedule();
                }, 33);
            }
        });
    };

    /**
     * Renders the current camera view using the container's actual dimensions.
     */
    render() {
        const {clientWidth: width, clientHeight: height} = this.viewport;
        if (width && height) {
            this.scene.resize(width, height, this.mobile.matches, this.cameraPanel?.projectionOverrides);
            this.markers?.orientToCamera(this.scene.camera.object);
            const outlineTarget = this.workspace?.selectedModel
                ?? this.markers?.getMarkerObject(this.workspace?.selectedMarkerId);
            this.instanceOutline?.update(this.workspace?.selectedPlacementId, outlineTarget);

            const showHover = Boolean(
                this.workspace?.isModelingActive
                && !this.placement?.drag
                && this.placement?.templateId === null
                && this.placement?.hovered
            );
            const hoverPlacementId = showHover ? this.placement.hovered.placementId : undefined;
            const hoverObject = showHover ? this.placement.hovered.object : null;
            this.hoverOutline?.update(
                hoverPlacementId && hoverPlacementId !== this.workspace?.selectedPlacementId ? hoverPlacementId : undefined,
                hoverObject && hoverObject !== outlineTarget ? hoverObject : null
            );
            this.scene.render();
            this.cameraPanel?.refresh();
        }
    }

    /**
     * Cancels pending loads and removes the controls, resize observer, and canvas.
     */
    dispose() {
        delete this.host.dataset.sceneReady;
        delete this.host.dataset.renderBackend;
        this.resizeObserver?.disconnect();
        if (this.frame !== null) {
            cancelAnimationFrame(this.frame);
            this.frame = null;
        }
        if (this.idleTimer !== null && this.idleTimer !== undefined) {
            window.clearTimeout(this.idleTimer);
            this.idleTimer = null;
        }
        this.workspace?.scripting?.dispose();
        this.workspace?.animation?.dispose();
        this.workspace?.runtimePlayer?.dispose();
        this.controls?.removeEventListener('change', this.schedule);
        this.controls?.dispose();
        this.controls = null;
        this.input = null;
        this.session.openRequest = null;
        this.templateRequest = null;
        this.cameraPanel = null;
        this.sidebarTools = null;
        this.projectPanel = null;
        this.workspace = null;
        this.placement = null;
        this.instanceOutline?.dispose();
        this.instanceOutline = null;
        this.hoverOutline?.dispose();
        this.hoverOutline = null;
        this.placementPreview?.dispose();
        this.placementPreview = null;
        this.markers?.dispose();
        this.markers = null;
        this.groups?.dispose();
        this.groups = null;
        this.scene?.dispose();
    }

}
