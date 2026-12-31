import {InputControls} from './Controls/InputControls.js';
import {PlacementControls} from './Controls/PlacementControls.js';
import {DEFAULT_CAMERA_POSE, HOVER_OUTLINE_COLOR} from './Data/Constants.js';
import {ProjectSession} from './Data/ProjectSession.js';
import {SceneGroups} from './Data/SceneGroups.js';
import {SceneObjects} from './Data/SceneObjects.js';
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
    terrainManager = new Terrain();
    templateRegistry = new TemplateRegistry();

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
                await this.session.applyImportedDocument(savedProject, () => !signal.aborted);
            } else if (loaded?.editorData) {
                await this.session.applyEditorSection(loaded.editorData, () => !signal.aborted);
            }
            signal.throwIfAborted();

            this.workspace.refresh();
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
        this.menuBar = new MenuBar(menu, {
            'new-project': async () => {
                this.session.clearTemporaryProject();
                await this.activateTemplate('empty', signal);
                return 'Neues leeres Projekt gestartet.';
            },
            'load-template': async (button) => {
                this.session.clearTemporaryProject();
                const label = await this.activateTemplate(button.dataset.templateId, signal);
                return label ? `Vorlage „${label}“ geladen.` : undefined;
            },
            'save-temp-project': () => this.session.saveTemporaryProject(),
            'export-project': (button) => this.session.exportProjectZip(button, signal, 'web'),
            'export-project-web': (button) => this.session.exportProjectZip(button, signal, 'web'),
            'export-project-hq': (button) => this.session.exportProjectZip(button, signal, 'hq'),
            'save-project': () => this.session.saveProject(),
            'export-terrain': (button) => this.session.saveTerrain(button, signal),
            'choose-project': () => fileInput?.click(),
            'open-project': async () => {
                const message = await this.session.openProject(fileInput, signal);
                if (message && !signal.aborted) {
                    this.placement?.finish();
                    this.workspace.refresh();
                    this.session.resetHistory();
                }
                return message;
            },
            'undo': () => this.session.undo(),
            'redo': () => this.session.redo(),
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
        this.session.openRequest = null;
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
