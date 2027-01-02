import {
    HISTORY_LIMIT,
    LEGACY_CAMERA_FORMAT,
    PLACEMENT_FORMAT,
    PROJECT_FILE,
    SCENE_ID,
    TEMP_PROJECT_STORAGE_KEY
} from './Constants.js';
import {HistoryManager} from './HistoryManager.js';
import {ProjectBridgeClient} from './ProjectBridgeClient.js';
import {ProjectDocument} from './ProjectDocument.js';
import {ProjectWorkspace} from './ProjectWorkspace.js';
import {SceneState} from './SceneState.js';
import {ProjectFiles} from '../Files/ProjectFiles.js';
import {Terrain} from '../Terrain/Terrain.js';
import {TerrainMaterialCatalog} from '../Terrain/TerrainMaterialCatalog.js';

/**
 * Manages project persistence (temporary autosave, JSON save/open, ZIP/GLB exports),
 * multi-scene project state, terrain/editor section hydration, and undo/redo history.
 */
export class ProjectSession {
    projectDocument = new ProjectDocument();
    projectWorkspace = new ProjectWorkspace();
    bridgeClient = new ProjectBridgeClient();
    sceneState = new SceneState();
    projectFiles = new ProjectFiles();
    terrainManager = new Terrain();
    history = new HistoryManager(HISTORY_LIMIT);
    historyReady = false;
    isRestoringHistory = false;
    /** @type {File | null} */
    openRequest = null;

    /**
     * @param {object} options Live editor collaborators and UI hooks.
     * @param {() => import('../Scenes/EmptyScene.js').EmptyScene} options.getScene Returns active scene.
     * @param {() => import('three/addons/controls/OrbitControls.js').OrbitControls} options.getControls Returns orbit controls.
     * @param {() => import('../Panels/CameraPanel.js').CameraPanel} options.getCameraPanel Returns camera inspector.
     * @param {() => import('./SceneGroups.js').SceneGroups | null} options.getGroups Returns custom groups store.
     * @param {import('./SceneObjects.js').SceneObjects} options.objects Waypoint markers store.
     * @param {import('../Terrain/TerrainOperations.js').TerrainOperations} options.terrainOperations Terrain operations store.
     * @param {() => import('../UI/WorkspaceManager.js').WorkspaceManager | null} options.getWorkspace Returns workspace manager.
     * @param {() => import('../Controls/PlacementControls.js').PlacementControls | null} options.getPlacement Returns placement controls.
     * @param {() => import('../UI/MenuBar.js').MenuBar | null} options.getMenuBar Returns menu bar for status notifications.
     * @param {() => void} options.onUpdateMarkers Syncs markers after state restoration.
     * @param {() => void} options.onRedraw Marks shadows dirty and schedules a render frame.
     */
    constructor({
        getScene,
        getControls,
        getCameraPanel,
        getGroups,
        objects,
        terrainOperations,
        animationStore = null,
        scriptStore = null,
        getWorkspace,
        getPlacement,
        getMenuBar,
        onUpdateMarkers,
        onRedraw
    }) {
        this.getScene = getScene;
        this.getControls = getControls;
        this.getCameraPanel = getCameraPanel;
        this.getGroups = getGroups;
        this.objects = objects;
        this.terrainOperations = terrainOperations;
        this.animationStore = animationStore;
        this.scriptStore = scriptStore;
        this.getWorkspace = getWorkspace;
        this.getPlacement = getPlacement;
        this.getMenuBar = getMenuBar;
        this.onUpdateMarkers = onUpdateMarkers;
        this.onRedraw = onRedraw;
    }

    /**
     * Reads a temporarily saved project from localStorage if available and valid.
     * @returns {object | null}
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
     * Removes any temporarily saved project snapshot from localStorage.
     */
    clearTemporaryProject() {
        localStorage.removeItem(TEMP_PROJECT_STORAGE_KEY);
    }

    /**
     * Builds the serializable `editor` section including groups, markers, terrain operations,
     * and active PBR terrain material/splat data.
     * @param {{includeSplatDataUrl?: boolean}} [options] Whether to embed painted splat PNGs as data URLs.
     * @returns {object}
     */
    buildEditorSection({includeSplatDataUrl = true} = {}) {
        const scene = this.getScene();
        const terrainMaterial = TerrainMaterialCatalog.snapshotMaterial(scene?.terrain, {includeSplatDataUrl});
        const animation = this.animationStore?.hasTracks() ? this.animationStore.toDocument() : null;
        const scripts = this.scriptStore?.hasScripts() ? this.scriptStore.toDocument() : null;
        return {
            ...this.objects.toDocument(),
            groups: this.getGroups()?.toDocument() ?? [],
            terrain: this.terrainOperations.toDocument(),
            ...(terrainMaterial ? {terrainMaterial} : {}),
            ...(animation ? {animation} : {}),
            ...(scripts ? {scripts} : {})
        };
    }

    /**
     * Captures a full serializable document of the currently active 3D scene.
     * @param {{includeSplatDataUrl?: boolean}} [options] Snapshot options.
     * @returns {object}
     */
    captureActiveSceneDocument({includeSplatDataUrl = true} = {}) {
        const scene = this.getScene();
        const controls = this.getControls();
        const cameraPanel = this.getCameraPanel();
        const document = this.projectDocument.snapshotProject(
            scene,
            controls.target,
            cameraPanel.projectionOverrides
        );
        document.templateId = scene.templateId;
        document.terrainType = scene.terrainType;
        document.editor = this.buildEditorSection({includeSplatDataUrl});
        return document;
    }

    /**
     * Persists the active scene's live state into the multi-scene ProjectWorkspace store.
     */
    syncActiveSceneSnapshot() {
        const scene = this.getScene();
        const active = this.projectWorkspace.getActiveScene();
        if (!scene || !active || !this.getControls() || !this.getCameraPanel()) {
            return;
        }
        const doc = this.captureActiveSceneDocument({includeSplatDataUrl: true});
        this.projectWorkspace.updateSceneSnapshot(active.id, doc, {
            templateId: scene.templateId,
            terrainType: scene.terrainType
        });
    }

    /**
     * Saves the complete multi-scene project in localStorage, and when linked via Project Bridge,
     * writes it directly to `<project>/scenes/project.json`.
     * @param {AbortSignal} [signal] Optional abort signal.
     * @returns {Promise<string>}
     */
    async saveTemporaryProject(signal = undefined) {
        this.syncActiveSceneSnapshot();
        const doc = this.projectWorkspace.toDocument();
        localStorage.setItem(TEMP_PROJECT_STORAGE_KEY, JSON.stringify(doc));

        const bridge = this.projectWorkspace.bridge;
        if (bridge?.slug) {
            const saved = await this.bridgeClient.saveProject(bridge.slug, doc, signal);
            return `Projekt in „${bridge.slug}/${saved.path}“ gespeichert.`;
        }
        return 'Projekt temporär gespeichert.';
    }

    /**
     * Initializes/links a local Project Bridge folder and loads its `scenes/project.json` when present.
     * @param {string} slug Folder slug inside the mounted projects directory.
     * @param {{createName?: string}} [options] Optional display name when creating a new folder.
     * @param {AbortSignal} [signal] Optional abort signal.
     * @returns {Promise<{entry: object | null, manifest: object, createdInitialScene: boolean}>}
     */
    async connectBridgeProject(slug, options = {}, signal = undefined) {
        await this.bridgeClient.initProject(slug, options.createName ? {name: options.createName} : {}, signal);
        const loaded = await this.bridgeClient.loadProject(slug, signal);
        const bridgeMeta = {
            slug: loaded.slug,
            name: loaded.manifest?.name || loaded.slug,
            scenesFile: loaded.manifest?.scenesFile || 'scenes/project.json',
            entryModule: loaded.manifest?.entryModule || 'src/main.js',
            entryModuleUrl: loaded.entryModuleUrl || ProjectBridgeClient.buildFileUrl(loaded.slug, loaded.manifest?.entryModule || 'src/main.js'),
            assetsDir: loaded.manifest?.assetsDir || 'assets'
        };

        let entry = null;
        let createdInitialScene = false;
        if (loaded.document) {
            entry = this.projectWorkspace.loadFromDocument(loaded.document);
            this.projectWorkspace.setBridge(bridgeMeta);
        } else {
            this.projectWorkspace.setProjectName(bridgeMeta.name);
            this.projectWorkspace.setBridge(bridgeMeta);
            this.syncActiveSceneSnapshot();
            await this.bridgeClient.saveProject(bridgeMeta.slug, this.projectWorkspace.toDocument(), signal);
            createdInitialScene = true;
        }
        localStorage.setItem(TEMP_PROJECT_STORAGE_KEY, JSON.stringify(this.projectWorkspace.toDocument()));
        return {entry, manifest: loaded.manifest, createdInitialScene};
    }

    /**
     * Detaches the active external Project Bridge link while keeping the loaded project in browser memory.
     */
    disconnectBridgeProject() {
        this.projectWorkspace.clearBridge();
        this.syncActiveSceneSnapshot();
        localStorage.setItem(TEMP_PROJECT_STORAGE_KEY, JSON.stringify(this.projectWorkspace.toDocument()));
    }

    /**
     * Downloads the full multi-scene project (including cameras, objects, and painted terrain splat masks) as JSON.
     */
    saveProject() {
        this.syncActiveSceneSnapshot();
        const slug = this.projectWorkspace.id || 'projekt';
        this.projectFiles.downloadJson(this.projectWorkspace.toDocument(), `${slug}-${PROJECT_FILE}`);
    }

    /**
     * Builds an exportable ZIP Blob for the current project (single- or multi-scene) without downloading it yet.
     * @param {'web' | 'hq' | 'webapp'} quality Export quality/target preset.
     * @param {AbortSignal} signal Cancels packaging if aborted.
     * @param {{appName?: string}} [overrides] Optional export metadata overrides.
     * @returns {Promise<Blob>}
     */
    async buildExportZipBlob(quality, signal, overrides = {}) {
        this.syncActiveSceneSnapshot();
        const scene = this.getScene();
        const controls = this.getControls();
        const cameraPanel = this.getCameraPanel();
        const {TemplateExporter} = await import('../Files/TemplateExporter.js');
        signal.throwIfAborted();
        return new TemplateExporter().exportZip({
            scene,
            target: controls.target,
            projectionOverrides: cameraPanel.projectionOverrides,
            groups: this.getGroups(),
            objects: this.objects,
            terrainOperations: this.terrainOperations,
            animationStore: this.animationStore,
            scriptStore: this.scriptStore,
            projectWorkspace: this.projectWorkspace,
            signal,
            quality,
            ...(overrides.appName ? {appNameOverride: overrides.appName} : {})
        });
    }

    /**
     * Exports the current project (single- or multi-scene), modular JSONs, used GLB models, and optional splat masks as ZIP.
     * @param {HTMLButtonElement} button Trigger button disabled while packaging.
     * @param {AbortSignal} signal Cancels the export if the editor closes.
     * @param {'web' | 'hq' | 'webapp'} [quality='web'] Export quality preset.
     * @returns {Promise<string>}
     */
    async exportProjectZip(button, signal, quality = 'web') {
        button.disabled = true;
        try {
            const scene = this.getScene();
            const zipBlob = await this.buildExportZipBlob(quality, signal);
            signal.throwIfAborted();
            const slug = (this.projectWorkspace.id || scene.templateId || 'projekt')
                .replace(/[^a-z0-9_-]+/gi, '-')
                .toLowerCase();
            const suffix = quality === 'hq'
                ? 'hq-archiv'
                : (quality === 'webapp' ? 'webapp-pwa' : 'web-vorlage');
            this.projectFiles.downloadBlob(zipBlob, `${slug}-${suffix}.zip`);
            if (quality === 'hq') {
                return 'Projekt als HQ-Archiv (ZIP) exportiert.';
            }
            if (quality === 'webapp') {
                return 'Eigenständige Web-App / Offline-PWA (ZIP) exportiert.';
            }
            return 'Projekt als Web-Vorlage (ZIP) exportiert.';
        } finally {
            button.disabled = false;
        }
    }

    /**
     * Downloads the terrain mesh and its textures from the active project as a standalone GLB.
     * @param {HTMLButtonElement} button Trigger button disabled during export.
     * @param {AbortSignal} signal Cancels export on disposal.
     * @returns {Promise<string>}
     */
    async saveTerrain(button, signal) {
        button.disabled = true;
        try {
            const {TerrainExport} = await import('../Files/TerrainExport.js');
            signal.throwIfAborted();
            const file = await new TerrainExport().exportTerrain(this.getScene().terrain);
            signal.throwIfAborted();
            this.projectFiles.downloadBlob(file, 'terrain.glb');
            return 'Gelände als GLB exportiert.';
        } finally {
            button.disabled = false;
        }
    }

    /**
     * Applies the saved editor camera pose after the world and controls are ready.
     */
    restoreProjectCamera() {
        const scene = this.getScene();
        const camera = scene?.projectCamera;
        if (camera) {
            this.getCameraPanel()?.restore(camera, this.projectDocument.cameraOverrides(camera));
        }
    }

    /**
     * Applies serialized groups, markers, terrain operations, and optional PBR terrain material/splat data.
     * @param {object} editorSection Serialized editor payload.
     * @param {() => boolean} [isCurrent] Optional guard for async terrain material restoration.
     * @returns {Promise<void>}
     */
    async applyEditorSection(editorSection, isCurrent = () => true) {
        const scene = this.getScene();
        const groups = this.getGroups()?.readSceneGroups(editorSection) ?? [];
        const records = this.objects.readSceneObjects(editorSection);
        const terrainOperations = this.terrainOperations.readTerrainOperations(editorSection);

        this.getGroups()?.replace(groups);
        this.objects.replace(records);
        this.terrainOperations.replace(terrainOperations);
        this.animationStore?.loadFromDocument(editorSection?.animation);
        this.scriptStore?.loadFromDocument(editorSection?.scripts);
        if (scene.terrain) {
            this.terrainManager.updateTerrain(scene.terrain, this.terrainOperations.records.values());
            scene.conformToTerrain();
            if (editorSection?.terrainMaterial && isCurrent()) {
                await scene.restoreTerrainMaterial(editorSection.terrainMaterial);
            }
        }
        if (isCurrent()) {
            this.onUpdateMarkers();
        }
    }

    /**
     * Applies a full project JSON document and its editor section (including PBR preset & splat mask).
     * @param {object} data Parsed project document.
     * @param {() => boolean} isCurrent Guard returning false when superseded by another load.
     * @returns {Promise<boolean>}
     */
    async applyImportedDocument(data, isCurrent) {
        const scene = this.getScene();
        const groups = this.getGroups()?.readSceneGroups(data?.editor) ?? [];
        const records = this.objects.readSceneObjects(data?.editor);
        const terrainOperations = this.terrainOperations.readTerrainOperations(data?.editor);
        const terrainMaterial = data?.editor?.terrainMaterial ?? null;

        if (terrainMaterial?.presetId && scene.terrain) {
            const currentPreset = TerrainMaterialCatalog.getController(scene.terrain)?.presetId ?? 'default';
            if (currentPreset !== terrainMaterial.presetId) {
                await scene.applyTerrainMaterialPreset(terrainMaterial.presetId);
                if (!isCurrent()) {
                    return false;
                }
            }
        }

        if (await scene.applyProject(data, isCurrent)) {
            this.getGroups()?.replace(groups);
            this.objects.replace(records);
            this.terrainOperations.replace(terrainOperations);
            this.animationStore?.loadFromDocument(data?.editor?.animation);
            this.scriptStore?.loadFromDocument(data?.editor?.scripts);
            if (scene.terrain) {
                this.terrainManager.updateTerrain(scene.terrain, this.terrainOperations.records.values());
                scene.conformToTerrain();
                if (terrainMaterial) {
                    await scene.restoreTerrainMaterial(terrainMaterial);
                    if (!isCurrent()) {
                        return false;
                    }
                }
            }
            this.onUpdateMarkers();
            this.restoreProjectCamera();
            return true;
        }
        return false;
    }

    /**
     * Opens a project or an earlier camera or placement file through the same file chooser.
     * @param {HTMLInputElement} input File input element.
     * @param {AbortSignal} signal Cancellation signal.
     * @returns {Promise<string | undefined>}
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
        if (ProjectWorkspace.isMultiSceneDocument(data)) {
            const activeEntry = this.projectWorkspace.loadFromDocument(data);
            return {multiSceneEntry: activeEntry, message: `Projekt „${this.projectWorkspace.name}“ geöffnet.`};
        }
        if (data?.format === LEGACY_CAMERA_FORMAT) {
            this.getCameraPanel()?.restore(this.projectFiles.readLegacyCamera(data, SCENE_ID));
            return 'Kameraeinstellungen importiert.';
        }
        if (data?.format === PLACEMENT_FORMAT) {
            const scene = this.getScene();
            if (scene.scatter && await scene.scatter.replace(data, isCurrent)) {
                return 'Platzierungen importiert.';
            }
            return;
        }
        if (await this.applyImportedDocument(data, isCurrent)) {
            return 'Projekt geöffnet.';
        }
    }

    /**
     * Captures the current undoable scene and editor state (excluding camera orbit pose).
     * @returns {object}
     */
    captureHistorySnapshot() {
        const scene = this.getScene();
        return {
            world: this.sceneState.snapshotScene(scene),
            placements: scene.scatter ? scene.scatter.toDocument() : null,
            splatRevision: this.getPlacement()?.terrainBrush.getRevision(scene.terrain) ?? null,
            editor: {
                ...this.objects.toDocument(),
                groups: this.getGroups()?.toDocument() ?? [],
                terrain: this.terrainOperations.toDocument(),
                ...(this.animationStore?.hasTracks() ? {animation: this.animationStore.toDocument()} : {}),
                ...(this.scriptStore?.hasScripts() ? {scripts: this.scriptStore.toDocument()} : {})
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
        if (!this.historyReady || this.isRestoringHistory || this.getPlacement()?.drag || !this.getScene()?.scene) {
            return;
        }
        this.history.push(this.captureHistorySnapshot());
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
                    this.getMenuBar()?.showStatus(message);
                }
            });
        } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
            event.preventDefault();
            void this.redo().then((message) => {
                if (message) {
                    this.getMenuBar()?.showStatus(message);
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
        const scene = this.getScene();
        const workspace = this.getWorkspace();
        const placement = this.getPlacement();
        placement?.finish();

        const prevMarkerId = workspace?.selectedMarkerId;
        const prevModelKey = workspace?.selectedModel?.userData?.projectKey ?? null;
        const wasModeling = Boolean(workspace?.isModelingActive);

        this.isRestoringHistory = true;
        try {
            const currentPlacements = scene.scatter ? scene.scatter.toDocument() : null;
            const placementsChanged = JSON.stringify(currentPlacements) !== JSON.stringify(snapshot.placements);
            await scene.installProject({
                camera: null,
                world: snapshot.world,
                placements: placementsChanged ? snapshot.placements : null
            }, () => !scene.loading.signal.aborted);

            await this.applyEditorSection(snapshot.editor, () => !scene.loading.signal.aborted);
            placement?.terrainBrush.restoreRevision(scene.terrain, snapshot.splatRevision);
            workspace?.refresh();

            if (wasModeling) {
                if (prevMarkerId && this.objects.records.has(prevMarkerId)) {
                    workspace.modeling.selectMarker(prevMarkerId);
                } else if (prevModelKey && scene.props) {
                    const restoredModel = scene.props.children.find(
                        (child) => child.userData.projectKey === prevModelKey
                    );
                    if (restoredModel) {
                        workspace.modeling.selectModel(restoredModel);
                    }
                }
            }
            this.onRedraw();
        } finally {
            this.isRestoringHistory = false;
        }
    }

}
