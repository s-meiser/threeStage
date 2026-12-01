import {Color, FogExp2, Group, Scene} from 'three';
import {Models} from '../Assets/Models.js';
import {Resources} from '../Assets/Resources.js';
import {DEFAULT_BACKGROUND_SCENE_COLORS, DEFAULT_TERRAIN} from '../Data/Constants.js';
import {ProjectDocument} from '../Data/ProjectDocument.js';
import {SceneState} from '../Data/SceneState.js';
import {TemplateLoader} from '../Templates/TemplateLoader.js';
import {Terrain} from '../Terrain/Terrain.js';
import {Renderer} from '../Viewport/Renderer.js';
import {Lighting} from '../World/Lighting.js';
import {Props} from '../World/Props.js';
import {ScatterWorld} from '../World/ScatterWorld.js';
import {DefaultCamera} from './DefaultCamera.js';

/** Editor scene supporting both a clean Empty Scene and modular template loading. */
export class EmptyScene {
    /** @type {{width: number, height: number, mobile: boolean} | null} */
    viewport = null;
    /** @type {object | null} */
    projectCamera = null;
    /** @type {WeakSet<object>} */
    shared = new WeakSet();
    /** @type {Group | null} */
    sources = null;
    /** @type {Record<string, Group> | null} */
    models = null;
    /** @type {ScatterWorld | null} */
    scatter = null;
    /** @type {Group | null} */
    props = null;
    templateId = 'empty';
    templateName = 'Empty';
    terrainType = 'flat';
    modelUrls = {};

    constructor(host) {
        this.resources = new Resources();
        this.modelsLoader = new Models();
        this.rendererManager = new Renderer();
        this.lighting = new Lighting();
        this.projectDocument = new ProjectDocument();
        this.sceneState = new SceneState();
        this.propsBuilder = new Props();
        this.terrainManager = new Terrain();
        this.templateLoader = new TemplateLoader();

        this.loading = new AbortController();
        this.scene = new Scene();
        this.fog = new FogExp2();
        this.background = {color: new Color(DEFAULT_BACKGROUND_SCENE_COLORS)};
        this.scene.background = this.background.color;

        this.lights = this.lighting.addLights(this.scene);
        this.camera = new DefaultCamera();
        this.renderer = this.rendererManager.createRenderer(host);
        this.resizeTerrain = (mesh, size) => this.terrainManager.resizeTerrain(mesh, size);
    }

    /**
     * Initializes the clean default Empty Scene template.
     */
    async setEmptyScene() {
        return this.loadTemplate('empty');
    }

    /**
     * Loads and installs a registered template ('empty', 'waldweg', etc.) into the live scene.
     */
    async loadTemplate(templateId, isCurrent = () => !this.loading.signal.aborted) {
        const {signal} = this.loading;
        const {manifest, terrainType, modelUrls, projectDocument, editorData} = await this.templateLoader.load(
            templateId,
            signal
        );
        const validated = this.projectDocument.validateProject(projectDocument, true);

        const [terrain, loadedModels] = await Promise.all([
            this.templateLoader.createTerrain(terrainType, signal, validated.world.terrain ?? DEFAULT_TERRAIN),
            this.modelsLoader.loadModels(modelUrls, signal)
        ]);

        if (signal.aborted || !isCurrent()) {
            this.resources.disposeObjects(terrain.parent, loadedModels.sources);
            if (signal.aborted) {
                signal.throwIfAborted();
            }
            return null;
        }

        this.clearTemplateResources();

        this.templateId = manifest.id ?? templateId;
        this.templateName = manifest.name ?? templateId;
        this.terrainType = terrainType;
        this.modelUrls = modelUrls;
        this.terrain = terrain;
        this.scene.add(terrain.parent);

        this.sources = loadedModels.sources;
        this.models = loadedModels.models;
        this.shared = this.resources.sharedResources(loadedModels.sources);

        if (Object.keys(this.models).length > 0) {
            this.props = new Group();
            this.props.name = 'Modelle';
            this.scene.add(this.props);
        }

        if (this.models.grass) {
            this.scatter = new ScatterWorld(this.terrain.parent, this.models.grass);
        }

        await this.installProject(validated, isCurrent);
        return {manifest, editorData};
    }

    /**
     * Validates and applies a saved project document (e.g. from temporary browser storage).
     */
    applyProject(document, isCurrent = () => !this.loading.signal.aborted) {
        const validated = this.projectDocument.validateProject(document, Boolean(this.resizeTerrain));
        return this.installProject(validated, isCurrent);
    }

    /**
     * Installs validated camera, world state, props, and optional scatter placements.
     */
    async installProject({camera, world, placements}, isCurrent) {
        const hasModelObjects = Boolean(
            world?.objects && (
                Object.hasOwn(world.objects, 'models')
                || Object.keys(world.objects).some((key) => key.startsWith('models/'))
            )
        );
        if (hasModelObjects && !this.props && this.models && Object.keys(this.models).length > 0) {
            this.props = new Group();
            this.props.name = 'Modelle';
            this.scene.add(this.props);
        }

        const nextProps = hasModelObjects && this.props ? new Group() : null;
        if (nextProps && this.models) {
            this.propsBuilder.addProps(nextProps, this.models, world.objects);
        }

        const applyWorld = this.sceneState.prepareSceneState(
            this,
            world,
            nextProps ?? this.props,
            this.resizeTerrain
        );

        const commitWorld = () => {
            applyWorld();
            if (nextProps && this.props) {
                this.resources.disposeModelEdits(this.props, this.shared);
                this.props.clear().copy(nextProps, false);
                for (const prop of [...nextProps.children]) {
                    this.props.add(prop);
                }
            }
            this.projectCamera = camera;
            if (camera) {
                const {near, far, zoom} = camera.projection;
                Object.assign(this.camera.object, {near, far, zoom});
                this.camera.object.updateProjectionMatrix();
            }
            this.viewport = null;
            this.renderer.shadowMap.needsUpdate = true;
        };

        try {
            if (placements && this.scatter) {
                return await this.scatter.replace(placements, isCurrent, commitWorld);
            }
            if (!isCurrent()) {
                return false;
            }
            commitWorld();
            return true;
        } finally {
            if (nextProps) {
                this.resources.disposeModelEdits(nextProps, this.shared);
            }
        }
    }

    /**
     * Disposes previous template terrain, scatter batches, models, and resets default scene environment & lights.
     */
    clearTemplateResources() {
        this.scatter?.dispose();
        this.scatter = null;

        if (this.terrain?.parent) {
            this.terrain.parent.removeFromParent();
            this.resources.disposeObjects(this.terrain.parent);
            this.terrain = null;
        }

        if (this.props) {
            this.resources.disposeModelEdits(this.props, this.shared);
            this.props.removeFromParent();
            this.props = null;
        }

        if (this.sources) {
            this.resources.disposeObjects(this.sources);
            this.sources = null;
        }
        this.models = null;
        this.shared = new WeakSet();

        if (this.lights) {
            this.lights.removeFromParent();
            this.resources.disposeObjects(this.lights);
        }
        this.lights = this.lighting.addLights(this.scene);

        this.scene.fog = null;
        this.fog.color.set(0xffffff);
        this.fog.density = .00025;
        this.background.color.set(DEFAULT_BACKGROUND_SCENE_COLORS);
        this.scene.background = this.background.color;
        this.renderer.toneMappingExposure = 1.06;
        this.renderer.shadowMap.enabled = true;
        this.projectCamera = null;
    }

    /**
     * Adjusts the projection and drawing buffer to the new canvas size.
     */
    resize(width, height, mobile, projection) {
        if (this.viewport?.width === width && this.viewport.height === height && this.viewport.mobile === mobile) {
            return;
        }
        this.viewport = {width, height, mobile};
        this.rendererManager.resizeRenderer(this.renderer, width, height, mobile);
        const overrides = projection ?? (
            this.projectCamera ? this.projectDocument.cameraOverrides(this.projectCamera) : undefined
        );
        this.camera.resize(width, height, mobile, overrides);
    }

    /**
     * Renders the scene using the current camera position.
     */
    render() {
        this.renderer.render(this.scene, this.camera.object);
    }

    /**
     * Releases WebGL resources and removes the canvas.
     */
    dispose() {
        if (this.loading.signal.aborted) {
            return;
        }
        this.loading.abort();
        this.scatter?.dispose();
        this.resources.disposeObjects(this.scene, this.sources);
        this.sources = null;
        this.models = null;
        this.renderer.dispose();
        this.renderer.domElement.remove();
    }

}
