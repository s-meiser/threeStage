import {Color, FogExp2, Group, Scene} from 'three';
import {Resources} from '../Assets/Resources.js';
import {SceneModelStore} from '../Assets/SceneModelStore.js';
import {DEFAULT_BACKGROUND_SCENE_COLORS, DEFAULT_TERRAIN, MODEL_PREFIX} from '../Data/Constants.js';
import {ProjectDocument} from '../Data/ProjectDocument.js';
import {SceneState} from '../Data/SceneState.js';
import {TemplateLoader} from '../Templates/TemplateLoader.js';
import {Terrain} from '../Terrain/Terrain.js';
import {TerrainMaterialCatalog} from '../Terrain/TerrainMaterialCatalog.js';
import {Renderer} from '../Viewport/Renderer.js';
import {Lighting} from '../World/Lighting.js';
import {Props} from '../World/Props.js';
import {ScatterWorld} from '../World/ScatterWorld.js';
import {SpaceBackdrop} from '../World/SpaceBackdrop.js';
import {WindSystem} from '../World/WindSystem.js';
import {DefaultCamera} from './DefaultCamera.js';

/** Editor scene supporting both a clean Empty Scene and modular template loading. */
export class EmptyScene {
    /** @type {{width: number, height: number, mobile: boolean} | null} */
    viewport = null;
    /** @type {object | null} */
    projectCamera = null;
    /** @type {import('three').Mesh | null} */
    terrain = null;
    /** @type {ScatterWorld | null} */
    scatter = null;
    /** @type {SpaceBackdrop | null} */
    spaceBackdrop = null;
    /** @type {Group | null} */
    props = null;
    /** @type {WindSystem} */
    wind = new WindSystem();
    templateId = 'empty';
    templateName = 'Empty';
    terrainType = 'flat';
    /** @type {'webgpu' | 'webgl2' | null} */
    renderBackend = null;
    rendererReady = false;

    constructor(host) {
        this.resources = new Resources();
        this.rendererManager = new Renderer();
        this.lighting = new Lighting();
        this.projectDocument = new ProjectDocument();
        this.sceneState = new SceneState();
        this.propsBuilder = new Props();
        this.terrainManager = new Terrain();
        this.terrainMaterialCatalog = new TerrainMaterialCatalog();
        this.templateLoader = new TemplateLoader();

        this.loading = new AbortController();
        this.modelStore = new SceneModelStore({
            projectDocument: this.projectDocument,
            wind: this.wind,
            signal: this.loading.signal
        });

        this.scene = new Scene();
        this.fog = new FogExp2();
        this.background = {color: new Color(DEFAULT_BACKGROUND_SCENE_COLORS)};
        this.scene.background = this.background.color;

        this.host = host;
        this.lights = this.lighting.addLights(this.scene);
        this.camera = new DefaultCamera();
        this.renderer = null;
        this.resizeTerrain = (mesh, size) => {
            this.terrainManager.resizeTerrain(mesh, size);
            this.conformToTerrain();
        };
    }

    /** Shared GPU resources registered across loaded models. */
    get shared() {
        return this.modelStore.shared;
    }

    /** Container holding loaded source model prototypes. */
    get sources() {
        return this.modelStore.sources;
    }

    /** Map of loaded model keys to prototype groups. */
    get models() {
        return this.modelStore.models;
    }

    /** Map of model keys to fetchable URLs. */
    get modelUrls() {
        return this.modelStore.modelUrls;
    }

    /** Map of procedural model descriptors keyed by asset ID. */
    get proceduralModels() {
        return this.modelStore.proceduralModels;
    }

    /** Global lazy-loaded asset catalog instance. */
    get assetCatalog() {
        return this.modelStore.assetCatalog;
    }

    /**
     * Probes hardware WebGPU availability, creates the renderer (preferring hardware WebGL 2 over
     * CPU software WebGPU adapters such as SwiftShader), and initializes the GPU backend.
     * @param {{forceWebGL?: boolean}} [options] Optional backend override.
     * @returns {Promise<'webgpu' | 'webgl2'>}
     */
    async initRenderer({forceWebGL = false} = {}) {
        const hardwareWebGPU = forceWebGL ? false : await this.rendererManager.hasHardwareWebGPU();
        if (this.loading.signal.aborted) {
            return 'webgl2';
        }
        this.renderer = this.rendererManager.createRenderer(this.host, {forceWebGL: forceWebGL || !hardwareWebGPU});
        const backend = await this.rendererManager.initRenderer(this.renderer);
        if (this.loading.signal.aborted) {
            this.renderer.dispose();
            this.renderer.domElement.remove();
            return backend;
        }
        this.renderBackend = backend;
        this.rendererReady = true;
        this.markShadowsDirty();
        return backend;
    }

    /**
     * Marks all shadow-casting light shadow maps dirty so they re-bake on the next rendered frame.
     */
    markShadowsDirty() {
        if (this.lights) {
            this.lights.traverse((node) => {
                if (node.isLight && node.shadow) {
                    node.shadow.needsUpdate = true;
                }
            });
        }
    }

    /**
     * Initializes the clean default Empty Scene template.
     */
    async setEmptyScene() {
        return this.loadTemplate('empty');
    }

    /**
     * Loads and installs a registered template ('empty', 'waldweg', 'space', etc.) into the live scene.
     */
    async loadTemplate(templateId, isCurrent = () => !this.loading.signal.aborted) {
        const {signal} = this.loading;
        const payload = await this.templateLoader.load(templateId, signal);
        return this.installLoadedTemplate(payload, templateId, isCurrent);
    }

    /**
     * Loads and installs a template directly from an arbitrary manifest URL (used by ThreeStagePlayer).
     * @param {string} manifestUrl URL pointing to a template.json manifest.
     * @param {() => boolean} [isCurrent] Cancellation guard.
     */
    async loadTemplateUrl(manifestUrl, isCurrent = () => !this.loading.signal.aborted) {
        const {signal} = this.loading;
        const payload = await this.templateLoader.loadFromUrl(manifestUrl, signal);
        return this.installLoadedTemplate(payload, payload.manifest?.id ?? 'custom', isCurrent);
    }

    /**
     * Validates and installs a pre-fetched template payload into the live scene.
     * @param {object} payload Loaded template bundle from TemplateLoader.
     * @param {string} fallbackId Fallback identifier when manifest omits id.
     * @param {() => boolean} [isCurrent] Cancellation guard.
     */
    async installLoadedTemplate(payload, fallbackId, isCurrent = () => !this.loading.signal.aborted) {
        const {signal} = this.loading;
        const {manifest, terrainType, modelUrls, proceduralModels, projectDocument, editorData} = payload;
        if (terrainType !== 'none') {
            void this.terrainMaterialCatalog.loadCatalog(signal).catch(() => {});
        }
        this.projectDocument.registerModelKeys([
            ...Object.keys(modelUrls),
            ...Object.keys(proceduralModels)
        ]);
        const validated = this.projectDocument.validateProject(projectDocument, true);

        const [terrain, loadedModels] = await Promise.all([
            this.templateLoader.createTerrain(terrainType, signal, validated.world.terrain ?? DEFAULT_TERRAIN),
            this.modelStore.loadTemplateModels(modelUrls, proceduralModels, signal)
        ]);

        if (signal.aborted || !isCurrent()) {
            this.resources.disposeObjects(...(terrain?.parent ? [terrain.parent] : []), loadedModels.sources);
            if (signal.aborted) {
                signal.throwIfAborted();
            }
            return null;
        }

        this.clearTemplateResources();

        this.templateId = manifest.id ?? fallbackId;
        this.templateName = manifest.name ?? fallbackId;
        this.terrainType = terrainType;
        this.terrain = terrain;
        if (terrain?.parent) {
            this.scene.add(terrain.parent);
        }
        if (terrainType === 'none') {
            this.spaceBackdrop = new SpaceBackdrop();
            this.spaceBackdrop.attach(this.scene);
        }

        this.modelStore.installTemplateModels(loadedModels, modelUrls, proceduralModels);

        if (Object.keys(this.models).length > 0) {
            this.ensurePropsGroup();
        }

        if (this.models.grass && this.terrain?.parent) {
            this.scatter = new ScatterWorld(this.terrain.parent, this.models.grass);
        }

        await this.installProject(validated, isCurrent);
        return {manifest, editorData};
    }

    /**
     * Ensures the top-level 'Modelle' group exists in the active scene.
     * @returns {Group}
     */
    ensurePropsGroup() {
        if (!this.props) {
            this.props = new Group();
            this.props.name = 'Modelle';
            this.scene.add(this.props);
        }
        return this.props;
    }

    /**
     * Loads a single model asset on demand and registers its shared resources for placement and export.
     * @param {string} assetId Unique asset identifier.
     * @param {string} [url] Optional explicit URL; resolved from the global AssetCatalog when omitted.
     * @param {AbortSignal} [signal=this.loading.signal] Cancellation signal.
     * @returns {Promise<Group>}
     */
    ensureModel(assetId, url, signal = this.loading.signal) {
        return this.modelStore.ensureModel(assetId, url, signal);
    }

    /**
     * Collects all model asset keys currently referenced by props or scatter in the scene.
     * @returns {string[]}
     */
    getUsedModelKeys() {
        return this.modelStore.getUsedModelKeys(this.props, this.scatter);
    }

    /**
     * Returns a map of asset keys to fetchable URLs restricted to models used in the active scene.
     * @returns {Record<string, string | null>}
     */
    getUsedModelUrls() {
        return this.modelStore.getUsedModelUrls(this.props, this.scatter);
    }

    /**
     * Validates and applies a saved project document (e.g. from temporary browser storage).
     * @param {object} document Serialized project document.
     * @param {() => boolean} [isCurrent] Guard returning false when superseded by another load.
     * @returns {Promise<boolean>}
     */
    async applyProject(document, isCurrent = () => !this.loading.signal.aborted) {
        try {
            await this.assetCatalog.load(this.loading.signal);
            this.projectDocument.registerModelKeys(this.assetCatalog.getModelAssets().map((entry) => entry.id));
        } catch (error) {
            if (this.loading.signal.aborted) {
                throw error;
            }
        }
        const validated = this.projectDocument.validateProject(document, Boolean(this.resizeTerrain));
        return this.installProject(validated, isCurrent);
    }

    /**
     * Installs validated camera, world state, props, and optional scatter placements.
     */
    async installProject({camera, world, placements}, isCurrent) {
        const referencedAssets = new Set();
        if (world?.objects) {
            for (const [path, state] of Object.entries(world.objects)) {
                if (!path.startsWith(MODEL_PREFIX) || path.slice(MODEL_PREFIX.length).includes('/')) {
                    continue;
                }
                if (typeof state?.asset === 'string' && !this.models?.[state.asset]) {
                    referencedAssets.add(state.asset);
                }
            }
        }

        if (referencedAssets.size > 0) {
            await Promise.all([...referencedAssets].map((assetId) => this.ensureModel(assetId)));
            if (!isCurrent()) {
                return false;
            }
        }

        const hasModelObjects = Boolean(
            world?.objects && (
                Object.hasOwn(world.objects, 'models')
                || Object.keys(world.objects).some((key) => key.startsWith(MODEL_PREFIX))
            )
        );
        if (hasModelObjects && !this.props && this.models && Object.keys(this.models).length > 0) {
            this.ensurePropsGroup();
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
            } else if (world?.objects && !hasModelObjects && this.props) {
                this.resources.disposeModelEdits(this.props, this.shared);
                this.props.removeFromParent();
                this.props = null;
            }
            if (camera) {
                this.projectCamera = camera;
                const {near, far, zoom} = camera.projection;
                Object.assign(this.camera.object, {near, far, zoom});
                this.camera.object.updateProjectionMatrix();
            }
            this.viewport = null;
            this.markShadowsDirty();
            this.conformToTerrain();
            this.syncNebulaClouds();
            this.syncWind();
        };

        try {
            if (placements && this.scatter) {
                const replaced = await this.scatter.replace(placements, isCurrent, commitWorld);
                if (replaced) {
                    this.syncWind();
                }
                return replaced;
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
     * Computes the world-space vector pointing toward the active directional sun light, if present.
     * @returns {import('three').Vector3 | null}
     */
    getSunDirection() {
        const sun = this.lights?.children.find((child) => child.userData?.projectKey === 'sun');
        if (!sun) {
            return null;
        }
        const target = this.lights?.children.find((child) => child.userData?.projectKey === 'sun-target');
        const direction = sun.position.clone();
        if (target) {
            direction.sub(target.position);
        }
        return direction.lengthSq() > 0 ? direction.normalize() : null;
    }

    /**
     * Snaps terrain-conforming procedural assets (such as grass carpet patches) to the live terrain surface.
     * @param {import('three').Object3D | null} [target=this.props] Specific object or full props group.
     */
    conformToTerrain(target = this.props) {
        if (!target || !this.terrain) {
            return;
        }
        let hasConforming = false;
        target.traverse((node) => {
            if (node.isMesh && node.userData?.conformToTerrain) {
                hasConforming = true;
            }
        });
        if (!hasConforming) {
            return;
        }
        if (this.modelStore.meadowGrassModule) {
            this.modelStore.meadowGrassModule.conformObjectToTerrain(target, this.terrain, this.shared);
            return;
        }
        void import('../Procedural/MeadowGrass/MeadowGrass.js').then(({MeadowGrass}) => {
            this.modelStore.meadowGrassModule = MeadowGrass;
            if (!this.loading.signal.aborted && this.terrain) {
                MeadowGrass.conformObjectToTerrain(target, this.terrain, this.shared);
            }
        });
    }

    /**
     * Switches the active terrain mesh to a global PBR texture template (or back to the default material).
     * @param {string} presetId Global terrain texture template ID or `'default'`.
     * @returns {Promise<void>}
     */
    async applyTerrainMaterialPreset(presetId) {
        if (!this.terrain) {
            return;
        }
        await this.terrainMaterialCatalog.applyPreset(this.terrain, presetId, this.loading.signal);
        this.markShadowsDirty();
    }

    /**
     * Restores a serialized PBR terrain preset, shader/splat tuning config, and optional hand-painted splat mask.
     * @param {{presetId?: string, config?: object, splatDataUrl?: string, splatMapUrl?: string} | null} state Saved state.
     * @returns {Promise<void>}
     */
    async restoreTerrainMaterial(state) {
        if (!this.terrain || !state) {
            return;
        }
        await this.terrainMaterialCatalog.restoreMaterial(this.terrain, state, this.loading.signal);
        this.markShadowsDirty();
    }

    /**
     * Synchronizes procedural 3D nebula cloud meshes with their serialized per-object configs.
     * @param {import('three').Object3D | null} [target=this.props] Target group or scene subtree.
     */
    syncNebulaClouds(target = this.props) {
        if (!target) {
            return;
        }
        let hasCloud = false;
        for (const child of target.children ?? []) {
            if (child.userData?.projectAsset === 'nebula-cloud' || child.userData?.nebulaCloud) {
                hasCloud = true;
                break;
            }
        }
        if (!hasCloud) {
            return;
        }
        if (this.modelStore.nebulaCloudModule) {
            this.modelStore.nebulaCloudModule.syncObjectTree(target, this.shared);
            return;
        }
        void import('../Procedural/SpaceCloud/NebulaCloud.js').then(({NebulaCloud}) => {
            this.modelStore.nebulaCloudModule = NebulaCloud;
            if (!this.loading.signal.aborted && target) {
                NebulaCloud.syncObjectTree(target, this.shared);
            }
        });
    }

    /**
     * Synchronizes global wind uniforms and per-object wind material hooks across models and landscape.
     */
    syncWind() {
        this.wind.setSunDirection(this.getSunDirection());
        this.wind.syncUniforms();
        this.wind.syncObjectTree(this.props, this.shared);
        this.wind.syncObjectTree(this.terrain?.parent, this.shared);
    }

    /**
     * Returns whether continuous animation frames are needed (e.g. active GPU wind, orbiting star systems, or drifting nebulae).
     * @returns {boolean}
     */
    get hasActiveAnimation() {
        const hasStarSystem = Boolean(this.modelStore.starSystemModule?.hasVisibleSystem(this.props));
        const hasNebulaMotion = Boolean(this.modelStore.nebulaCloudModule?.hasAnimatedCloud(this.props));
        return this.wind.isAnimated || hasStarSystem || hasNebulaMotion;
    }

    /**
     * Advances scene-level GPU shader animations such as global/local wind, orbiting star systems, and drifting nebula clouds.
     * @param {number} timeSeconds Elapsed time in seconds.
     */
    updateAnimation(timeSeconds) {
        this.wind.setSunDirection(this.getSunDirection());
        this.wind.update(timeSeconds);
        this.modelStore.starSystemModule?.animateObjectTree(this.props, timeSeconds);
        this.modelStore.nebulaCloudModule?.animateObjectTree(this.props, timeSeconds);
    }

    /**
     * Disposes previous template terrain, scatter batches, models, and resets default scene environment & lights.
     */
    clearTemplateResources() {
        this.wind.reset();
        this.scatter?.dispose();
        this.scatter = null;
        this.spaceBackdrop?.dispose();
        this.spaceBackdrop = null;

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

        this.modelStore.clear();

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
        this.markShadowsDirty();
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
     * Renders the scene using the current camera position once the GPU backend is initialized.
     */
    render() {
        if (!this.rendererReady) {
            return;
        }
        this.spaceBackdrop?.followCamera(this.camera.object);
        this.renderer.render(this.scene, this.camera.object);
    }

    /**
     * Releases GPU resources and removes the canvas.
     */
    dispose() {
        if (this.loading.signal.aborted) {
            return;
        }
        const wasReady = this.rendererReady;
        this.rendererReady = false;
        this.loading.abort();
        this.scatter?.dispose();
        this.spaceBackdrop?.dispose();
        this.spaceBackdrop = null;
        this.resources.disposeObjects(this.scene, this.sources);
        this.modelStore.sources = null;
        this.modelStore.models = null;
        if (wasReady) {
            this.renderer?.dispose();
        }
        this.renderer?.domElement?.remove();
    }

}
