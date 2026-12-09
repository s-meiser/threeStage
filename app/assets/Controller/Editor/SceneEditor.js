import {InputControls} from './Controls/InputControls.js';
import {PlacementControls} from './Controls/PlacementControls.js';
import {
    DEFAULT_CAMERA_POSE,
    HISTORY_LIMIT,
    HOVER_OUTLINE_COLOR,
    LEGACY_CAMERA_FORMAT,
    PLACEMENT_FORMAT,
    PROJECT_FILE,
    SCENE_ID,
    TEMP_PROJECT_STORAGE_KEY
} from './Data/Constants.js';
import {HistoryManager} from './Data/HistoryManager.js';
import {ProjectDocument} from './Data/ProjectDocument.js';
import {SceneGroups} from './Data/SceneGroups.js';
import {SceneObjects} from './Data/SceneObjects.js';
import {SceneState} from './Data/SceneState.js';
import {ProjectFiles} from './Files/ProjectFiles.js';
import {CameraPanel} from './Panels/CameraPanel.js';
import {DefaultOrbitControls} from './Scenes/DefaultOrbitControls.js';
import {EmptyScene} from './Scenes/EmptyScene.js';
import {TemplateRegistry} from './Templates/TemplateRegistry.js';
import {Terrain} from './Terrain/Terrain.js';
import {TerrainOperations} from './Terrain/TerrainOperations.js';
import {KeyboardOverlay} from './UI/KeyboardOverlay.js';
import {MenuBar} from './UI/MenuBar.js';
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
    projectDocument = new ProjectDocument();
    sceneState = new SceneState();
    projectFiles = new ProjectFiles();
    terrainManager = new Terrain();
    templateRegistry = new TemplateRegistry();
    history = new HistoryManager(HISTORY_LIMIT);
    historyReady = false;
    isRestoringHistory = false;

    /**
     * Initializes the editor container and starts loading the initial scene.
     */
    constructor(host, elements) {
        this.host = host;
        this.elements = elements;
        this.viewport = elements.viewport;
        this.mobile = matchMedia('(max-width: 780px)');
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

            const savedProject = this.readTemporaryProject();
            const initialTemplateId = savedProject?.templateId
                && this.templateRegistry.get(savedProject.templateId)
                ? savedProject.templateId
                : 'empty';

            const loaded = await this.scene.loadTemplate(initialTemplateId);
            signal.throwIfAborted();

            this.initCamera();
            this.initPanels(signal);
            this.initControls(signal);
            this.initMenuBar(signal);

            if (savedProject) {
                await this.applyImportedDocument(savedProject, () => !signal.aborted);
            } else if (loaded?.editorData) {
                this.applyEditorSection(loaded.editorData);
            }

            this.workspace.refresh();
            this.resetHistory();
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
        this.restoreProjectCamera();

        this.sidebarTools = new Sidebar(sidebar, this.scene, this.handleSceneEdit, this.mobile.matches, signal, {
            groups: this.groups,
            objects: this.objects,
            onHierarchyChange: () => {
                this.markers?.update(this.objects.records, this.workspace?.selectedMarkerId);
                this.workspace?.syncHierarchy();
                this.recordHistory();
                this.redraw();
            }
        });

        this.workspace = new WorkspaceManager({
            host: this.host,
            menu,
            sidebar,
            sidebarTools: this.sidebarTools,
            objects: this.objects,
            groups: this.groups,
            terrain: this.terrainOperations,
            scene: this.scene,
            mobile: this.mobile,
            onMarkerEdit: this.updateMarkers,
            onTerrainEdit: this.updateTerrainMesh,
            onInstanceEdit: this.handleSceneEdit,
            onInstanceSelect: this.schedule,
            onModelTreeChange: () => this.recordHistory(),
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
            onDragCommit: () => this.recordHistory(),
            onRequestTerrainMaterial: () => this.workspace.focusTerrainMaterial(),
            signal
        });
        window.addEventListener('keydown', this.handleHistoryShortcut, {signal});
    }

    /**
     * Populates the template submenu and connects all top menu bar actions.
     */
    initMenuBar(signal) {
        const {menu} = this.elements;
        const fileInput = menu.querySelector('[data-editor-action="open-project"]');
        this.undoButton = menu.querySelector('[data-editor-action="undo"]');
        this.redoButton = menu.querySelector('[data-editor-action="redo"]');
        this.history.onChange = () => this.updateHistoryButtons();
        this.updateHistoryButtons();
        this.populateTemplateMenu(menu);

        this.keyboardOverlay = new KeyboardOverlay({
            dialog: this.host.querySelector('[data-keyboard-overlay]'),
            signal
        });
        this.menuBar = new MenuBar(menu, {
            'new-project': async () => {
                localStorage.removeItem(TEMP_PROJECT_STORAGE_KEY);
                await this.activateTemplate('empty', signal);
                return 'Neues leeres Projekt gestartet.';
            },
            'load-template': async (button) => {
                localStorage.removeItem(TEMP_PROJECT_STORAGE_KEY);
                const label = await this.activateTemplate(button.dataset.templateId, signal);
                return label ? `Vorlage „${label}“ geladen.` : undefined;
            },
            'save-temp-project': () => this.saveTemporaryProject(),
            'export-project': (button) => this.exportProjectZip(button, signal, 'web'),
            'export-project-web': (button) => this.exportProjectZip(button, signal, 'web'),
            'export-project-hq': (button) => this.exportProjectZip(button, signal, 'hq'),
            'save-project': () => this.saveProject(),
            'export-terrain': (button) => this.saveTerrain(button, signal),
            'choose-project': () => fileInput?.click(),
            'open-project': async () => {
                const message = await this.openProject(fileInput, signal);
                if (message && !signal.aborted) {
                    this.placement?.finish();
                    this.workspace.refresh();
                    this.resetHistory();
                }
                return message;
            },
            'undo': () => this.undo(),
            'redo': () => this.redo(),
            'switch-workspace': (button) => this.workspace.switchWorkspace(button.dataset.workspace),
            'toggle-panel': (button) => this.workspace.togglePanel(button.dataset.editorPanel),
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

        if (loaded.editorData) {
            this.applyEditorSection(loaded.editorData);
        } else {
            this.updateMarkers();
        }

        if (this.scene.projectCamera) {
            this.restoreProjectCamera();
        } else {
            this.resetDefaultCamera();
        }

        this.workspace.switchWorkspace('layout');
        this.workspace.refresh();
        this.resetHistory();
        this.redraw();
        return loaded.manifest.name ?? templateId;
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
     * Applies serialized groups, markers, and terrain operations to the live editor state.
     */
    applyEditorSection(editorSection) {
        const groups = this.groups?.readSceneGroups(editorSection) ?? [];
        const records = this.objects.readSceneObjects(editorSection);
        const terrainOperations = this.terrainOperations.readTerrainOperations(editorSection);

        this.groups?.replace(groups);
        this.objects.replace(records);
        this.terrainOperations.replace(terrainOperations);
        if (this.scene.terrain) {
            this.terrainManager.updateTerrain(this.scene.terrain, this.terrainOperations.records.values());
            this.scene.conformToTerrain();
        }
        this.updateMarkers();
    }

    /**
     * Reads a temporarily saved project from localStorage if available and valid.
     */
    readTemporaryProject() {
        try {
            const raw = localStorage.getItem(TEMP_PROJECT_STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            localStorage.removeItem(TEMP_PROJECT_STORAGE_KEY);
            return null;
        }
    }

    /**
     * Saves the current project snapshot temporarily in localStorage.
     */
    saveTemporaryProject() {
        const document = this.projectDocument.snapshotProject(
            this.scene,
            this.controls.target,
            this.cameraPanel.projectionOverrides
        );
        document.templateId = this.scene.templateId;
        document.editor = {
            ...this.objects.toDocument(),
            groups: this.groups?.toDocument() ?? [],
            terrain: this.terrainOperations.toDocument()
        };
        localStorage.setItem(TEMP_PROJECT_STORAGE_KEY, JSON.stringify(document));
        return 'Projekt temporär gespeichert.';
    }

    /**
     * Exports the current project, modular JSONs, and used GLB models as a template ZIP archive.
     * @param {HTMLButtonElement} button Trigger button disabled while packaging.
     * @param {AbortSignal} signal Cancels the export if the editor closes.
     * @param {'web' | 'hq'} [quality='web'] Export quality preset ('web' or 'hq').
     * @returns {Promise<string>}
     */
    async exportProjectZip(button, signal, quality = 'web') {
        button.disabled = true;
        try {
            const {TemplateExporter} = await import('./Files/TemplateExporter.js');
            signal.throwIfAborted();
            const zipBlob = await new TemplateExporter().exportZip({
                scene: this.scene,
                target: this.controls.target,
                projectionOverrides: this.cameraPanel.projectionOverrides,
                groups: this.groups,
                objects: this.objects,
                terrainOperations: this.terrainOperations,
                signal,
                quality
            });
            signal.throwIfAborted();
            const slug = (this.scene.templateId || 'projekt').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
            const suffix = quality === 'hq' ? 'hq-archiv' : 'web-vorlage';
            this.projectFiles.downloadBlob(zipBlob, `${slug}-${suffix}.zip`);
            return quality === 'hq'
                ? 'Projekt als HQ-Archiv (ZIP) exportiert.'
                : 'Projekt als Web-Vorlage (ZIP) exportiert.';
        } finally {
            button.disabled = false;
        }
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
        this.recordHistory();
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
        this.recordHistory();
        this.redraw();
    };

    /**
     * Recomputes terrain vertex heights from active terrain operations.
     */
    updateTerrainMesh = () => {
        this.terrainManager.updateTerrain(this.scene.terrain, this.terrainOperations.records.values());
        this.scene.conformToTerrain();
        this.recordHistory();
        this.redraw();
    };

    /**
     * Captures the current undoable scene and editor state (excluding camera orbit pose).
     * @returns {object}
     */
    captureHistorySnapshot() {
        return {
            world: this.sceneState.snapshotScene(this.scene),
            placements: this.scene.scatter ? this.scene.scatter.toDocument() : null,
            splatRevision: this.placement?.terrainBrush.getRevision(this.scene.terrain) ?? null,
            editor: {
                ...this.objects.toDocument(),
                groups: this.groups?.toDocument() ?? [],
                terrain: this.terrainOperations.toDocument()
            }
        };
    }

    /**
     * Initializes or resets the undo/redo stack to the current scene state.
     */
    resetHistory() {
        this.historyReady = true;
        this.history.reset(this.captureHistorySnapshot());
    }

    /**
     * Pushes the current scene state onto the undo stack when not restoring or mid-drag.
     */
    recordHistory() {
        if (!this.historyReady || this.isRestoringHistory || this.placement?.drag || !this.scene?.terrain) {
            return;
        }
        this.history.push(this.captureHistorySnapshot());
    }

    /**
     * Synchronizes the enabled/disabled state of the Bearbeiten undo/redo menu buttons.
     */
    updateHistoryButtons() {
        if (this.undoButton) {
            this.undoButton.disabled = !this.history.canUndo;
        }
        if (this.redoButton) {
            this.redoButton.disabled = !this.history.canRedo;
        }
    }

    /**
     * Handles global Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z shortcuts outside editable text inputs.
     * @param {KeyboardEvent} event Window keydown event.
     */
    handleHistoryShortcut = (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) {
            return;
        }
        const target = event.target;
        if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]')) {
            return;
        }
        const key = event.key.toLowerCase();
        if (key === 'z' && !event.shiftKey) {
            event.preventDefault();
            void this.undo().then((message) => {
                if (message) {
                    this.menuBar?.showStatus(message);
                }
            });
        } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
            event.preventDefault();
            void this.redo().then((message) => {
                if (message) {
                    this.menuBar?.showStatus(message);
                }
            });
        }
    };

    /**
     * Undoes the most recent scene or editor change.
     * @returns {Promise<string | undefined>}
     */
    async undo() {
        const snapshot = this.history.undo();
        if (!snapshot) {
            return undefined;
        }
        await this.restoreHistorySnapshot(snapshot);
        return 'Änderung rückgängig gemacht.';
    }

    /**
     * Re-applies the next undone scene or editor change.
     * @returns {Promise<string | undefined>}
     */
    async redo() {
        const snapshot = this.history.redo();
        if (!snapshot) {
            return undefined;
        }
        await this.restoreHistorySnapshot(snapshot);
        return 'Änderung wiederhergestellt.';
    }

    /**
     * Restores a serialized undo/redo snapshot in place while preserving the user's camera orbit.
     * @param {object} snapshot Snapshot returned by HistoryManager.undo() or redo().
     * @returns {Promise<void>}
     */
    async restoreHistorySnapshot(snapshot) {
        this.placement?.finish();
        const prevMarkerId = this.workspace?.selectedMarkerId;
        const prevModelKey = this.workspace?.selectedModel?.userData?.projectKey ?? null;
        const wasModeling = Boolean(this.workspace?.isModelingActive);

        this.isRestoringHistory = true;
        try {
            const currentPlacements = this.scene.scatter ? this.scene.scatter.toDocument() : null;
            const placementsChanged = JSON.stringify(currentPlacements) !== JSON.stringify(snapshot.placements);
            await this.scene.installProject({
                camera: null,
                world: snapshot.world,
                placements: placementsChanged ? snapshot.placements : null
            }, () => !this.scene.loading.signal.aborted);

            this.applyEditorSection(snapshot.editor);
            this.placement?.terrainBrush.restoreRevision(this.scene.terrain, snapshot.splatRevision);
            this.workspace.refresh();

            if (wasModeling) {
                if (prevMarkerId && this.objects.records.has(prevMarkerId)) {
                    this.workspace.modeling.selectMarker(prevMarkerId);
                } else if (prevModelKey && this.scene.props) {
                    const restoredModel = this.scene.props.children.find(
                        (child) => child.userData.projectKey === prevModelKey
                    );
                    if (restoredModel) {
                        this.workspace.modeling.selectModel(restoredModel);
                    }
                }
            }
            this.redraw();
        } finally {
            this.isRestoringHistory = false;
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
     * Downloads the editable scene and the current camera as one JSON project.
     */
    saveProject() {
        const document = this.projectDocument.snapshotProject(
            this.scene,
            this.controls.target,
            this.cameraPanel.projectionOverrides
        );
        document.editor = {
            ...this.objects.toDocument(),
            groups: this.groups?.toDocument() ?? [],
            terrain: this.terrainOperations.toDocument()
        };
        this.projectFiles.downloadJson(document, PROJECT_FILE);
    }

    /**
     * Downloads the terrain mesh and its textures from the active project.
     */
    async saveTerrain(button, signal) {
        button.disabled = true;
        try {
            const {TerrainExport} = await import('./Files/TerrainExport.js');
            signal.throwIfAborted();
            const file = await new TerrainExport().exportTerrain(this.scene.terrain);
            signal.throwIfAborted();
            this.projectFiles.downloadBlob(file, 'terrain.glb');
            return 'Gelände als GLB exportiert.';
        } finally {
            button.disabled = false;
        }
    }

    /**
     * Applies the saved editor pose after the world and controls are ready.
     */
    restoreProjectCamera() {
        const camera = this.scene.projectCamera;
        if (camera) {
            this.cameraPanel.restore(camera, this.projectDocument.cameraOverrides(camera));
        }
    }

    /**
     * Applies a full project JSON document and its editor section to the active scene.
     */
    async applyImportedDocument(data, isCurrent) {
        const groups = this.groups?.readSceneGroups(data?.editor) ?? [];
        const records = this.objects.readSceneObjects(data?.editor);
        const terrainOperations = this.terrainOperations.readTerrainOperations(data?.editor);

        if (await this.scene.applyProject(data, isCurrent)) {
            this.groups?.replace(groups);
            this.objects.replace(records);
            this.terrainOperations.replace(terrainOperations);
            if (this.scene.terrain) {
                this.terrainManager.updateTerrain(this.scene.terrain, this.terrainOperations.records.values());
                this.scene.conformToTerrain();
            }
            this.updateMarkers();
            this.restoreProjectCamera();
            return true;
        }
        return false;
    }

    /**
     * Opens a project or an earlier camera or placement file through the same chooser.
     */
    async openProject(input, signal) {
        const [file] = input.files;
        input.value = '';
        if (!file) {
            return;
        }

        this.openRequest = file;
        const source = await file.text();
        const isCurrent = () => !signal.aborted && this.openRequest === file;
        if (!isCurrent()) {
            return;
        }
        const data = this.projectFiles.parseJson(source);
        if (data?.format === LEGACY_CAMERA_FORMAT) {
            this.cameraPanel.restore(this.projectFiles.readLegacyCamera(data, SCENE_ID));
            return 'Kameraeinstellungen importiert.';
        }
        if (data?.format === PLACEMENT_FORMAT) {
            if (this.scene.scatter && await this.scene.scatter.replace(data, isCurrent)) {
                return 'Platzierungen importiert.';
            }
            return;
        }
        if (await this.applyImportedDocument(data, isCurrent)) {
            return 'Projekt geöffnet.';
        }
    }

    /**
     * Batches camera and size changes into one animation frame.
     */
    schedule = () => {
        this.frame ??= requestAnimationFrame((time) => {
            this.input?.update(time);
            this.scene?.updateAnimation?.(time * 0.001);
            this.frame = null;
            this.render();
            if (this.input?.active || (this.scene?.hasActiveAnimation && !document.hidden)) {
                this.schedule();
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
        this.controls?.removeEventListener('change', this.schedule);
        this.controls?.dispose();
        this.controls = null;
        this.input = null;
        this.openRequest = null;
        this.templateRequest = null;
        this.cameraPanel = null;
        this.sidebarTools = null;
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
