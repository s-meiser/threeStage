import {Color, FogExp2, Group, Scene} from 'three';
import {AssetCatalog} from '../Assets/AssetCatalog.js';
import {Models} from '../Assets/Models.js';
import {Resources} from '../Assets/Resources.js';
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
import {WindSystem} from '../World/WindSystem.js';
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
    /** @type {WindSystem} */
    wind = new WindSystem();
    templateId = 'empty';
    templateName = 'Empty';
    terrainType = 'flat';
    modelUrls = {};
    /** @type {Record<string, {generator: string, metaUrl: string}>} */
    proceduralModels = {};
    /** @type {AssetCatalog} */
    assetCatalog = new AssetCatalog();
    /** @type {Map<string, Promise<Group>>} */
    pendingModels = new Map();
    /** @type {'webgpu' | 'webgl2' | null} */
    renderBackend = null;
    rendererReady = false;
    templateGeneration = 0;

    constructor(host) {
        this.resources = new Resources();
        this.modelsLoader = new Models();
        this.rendererManager = new Renderer();
        this.lighting = new Lighting();
        this.projectDocument = new ProjectDocument();
        this.sceneState = new SceneState();
        this.propsBuilder = new Props();
        this.terrainManager = new Terrain();
        this.terrainMaterialCatalog = new TerrainMaterialCatalog();
        this.templateLoader = new TemplateLoader();

        this.loading = new AbortController();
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

    /**
     * Probes hardware WebGPU availability, creates the renderer (preferring hardware WebGL 2 over
     * CPU software WebGPU adapters such as SwiftShader), and initializes the GPU backend.
     * @returns {Promise<'webgpu' | 'webgl2'>}
     */
    async initRenderer() {
        const hardwareWebGPU = await this.rendererManager.hasHardwareWebGPU();
        if (this.loading.signal.aborted) {
            return 'webgl2';
        }
        this.renderer = this.rendererManager.createRenderer(this.host, {forceWebGL: !hardwareWebGPU});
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
     * Loads and installs a registered template ('empty', 'waldweg', etc.) into the live scene.
     */
    async loadTemplate(templateId, isCurrent = () => !this.loading.signal.aborted) {
        const {signal} = this.loading;
        void this.terrainMaterialCatalog.loadCatalog(signal).catch(() => {});
        const {manifest, terrainType, modelUrls, proceduralModels, projectDocument, editorData} = await this.templateLoader.load(
            templateId,
            signal
        );
        const validated = this.projectDocument.validateProject(projectDocument, true);

        const [terrain, loadedModels, loadedProcedural] = await Promise.all([
            this.templateLoader.createTerrain(terrainType, signal, validated.world.terrain ?? DEFAULT_TERRAIN),
            this.modelsLoader.loadModels(modelUrls, signal),
            this.loadProceduralModels(proceduralModels, signal)
        ]);

        if (signal.aborted || !isCurrent()) {
            this.resources.disposeObjects(terrain.parent, loadedModels.sources, loadedProcedural.sources);
            if (signal.aborted) {
                signal.throwIfAborted();
            }
            return null;
        }

        for (const [key, model] of Object.entries(loadedProcedural.models)) {
            loadedModels.sources.add(model);
            loadedModels.models[key] = model;
        }

        this.clearTemplateResources();

        this.templateId = manifest.id ?? templateId;
        this.templateName = manifest.name ?? templateId;
        this.terrainType = terrainType;
        this.modelUrls = {
            ...modelUrls,
            ...Object.fromEntries(
                Object.entries(proceduralModels ?? {}).map(([key, entry]) => [key, entry.metaUrl ?? null])
            )
        };
        this.proceduralModels = {...(proceduralModels ?? {})};
        this.terrain = terrain;
        this.scene.add(terrain.parent);

        this.sources = loadedModels.sources;
        this.models = loadedModels.models;
        this.shared = this.resources.sharedResources(loadedModels.sources);
        this.projectDocument.registerModelKeys(Object.keys(this.models));

        if (Object.keys(this.models).length > 0) {
            this.ensurePropsGroup();
        }

        if (this.models.grass) {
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
     * @param {AbortSignal} [signal=this.loading.signal] Signal that cancels the request on scene disposal.
     * @returns {Promise<Group>}
     */
    async ensureModel(assetId, url, signal = this.loading.signal) {
        if (this.models?.[assetId]) {
            return this.models[assetId];
        }
        if (this.pendingModels.has(assetId)) {
            return this.pendingModels.get(assetId);
        }

        const generation = this.templateGeneration;
        const loadTask = (async () => {
            let catalogAsset = this.assetCatalog.getAsset(assetId);
            if (!catalogAsset && (!url || !this.assetCatalog.loaded)) {
                await this.assetCatalog.load(signal);
                this.projectDocument.registerModelKeys(this.assetCatalog.getModelAssets().map((entry) => entry.id));
                catalogAsset = this.assetCatalog.getAsset(assetId);
            }
            const resolvedUrl = url ?? catalogAsset?.url ?? null;
            if (!resolvedUrl && catalogAsset?.kind !== 'procedural') {
                throw new Error(`Unbekanntes Modell-Asset: ${assetId}`);
            }

            const model = catalogAsset?.kind === 'procedural'
                ? await this.loadProceduralModel(catalogAsset, resolvedUrl, signal)
                : await this.modelsLoader.loadSingleModel(resolvedUrl, signal);
            if (signal.aborted || generation !== this.templateGeneration) {
                this.resources.disposeObjects(model);
                signal.throwIfAborted();
                throw new Error('Vorlage wurde während des Modell-Ladens gewechselt.');
            }

            if (!this.sources) {
                this.sources = new Group();
            }
            if (!this.models) {
                this.models = {};
            }
            this.sources.add(model);
            this.models[assetId] = model;
            this.resources.sharedResources(model, this.shared);
            this.modelUrls[assetId] = resolvedUrl;
            if (catalogAsset?.kind === 'procedural') {
                this.proceduralModels[assetId] = {
                    generator: catalogAsset.generator ?? assetId,
                    metaUrl: resolvedUrl
                };
            }
            this.projectDocument.registerModelKeys([assetId]);
            return model;
        })();

        this.pendingModels.set(assetId, loadTask);
        try {
            return await loadTask;
        } finally {
            if (this.pendingModels.get(assetId) === loadTask) {
                this.pendingModels.delete(assetId);
            }
        }
    }

    /**
     * Loads a map of procedural template models in parallel and groups them for disposal.
     * @param {Record<string, {generator: string, metaUrl: string}>} proceduralModels Procedural model entries from template.json.
     * @param {AbortSignal} signal Cancels downloads on scene disposal.
     * @returns {Promise<{models: Record<string, Group>, sources: Group}>}
     */
    async loadProceduralModels(proceduralModels, signal) {
        const entries = Object.entries(proceduralModels ?? {});
        const sources = new Group();
        const models = {};
        if (entries.length === 0) {
            return {models, sources};
        }

        const results = await Promise.allSettled(entries.map(async ([key, {generator, metaUrl}]) => {
            const model = await this.loadProceduralModel({id: key, generator}, metaUrl, signal);
            sources.add(model);
            models[key] = model;
        }));
        const failure = results.find((result) => result.status === 'rejected');
        if (signal.aborted || failure) {
            this.resources.disposeObjects(sources);
            signal.throwIfAborted();
            throw failure.reason;
        }

        return {models, sources};
    }

    /**
     * Dynamically loads a procedural 3D model generator and reconstructs its Three.js scene group.
     * @param {import('../Assets/AssetCatalog.js').AssetEntry} asset Catalog entry with generator metadata.
     * @param {string} metaUrl Resolved metadata URL for the procedural asset.
     * @param {AbortSignal} signal Cancels downloads on scene disposal.
     * @returns {Promise<Group>}
     */
    async loadProceduralModel(asset, metaUrl, signal) {
        if (asset.generator === 'treea') {
            const {TreeAReconstruction} = await import('../Procedural/TreeA/TreeAReconstruction.js');
            signal.throwIfAborted();
            return new TreeAReconstruction().load(metaUrl, signal);
        }
        if (asset.generator === 'grass-patch' || asset.generator === 'grass-blade') {
            const {MeadowGrass} = await import('../Procedural/MeadowGrass/MeadowGrass.js');
            signal.throwIfAborted();
            this.meadowGrassModule = MeadowGrass;
            const generator = new MeadowGrass();
            return asset.generator === 'grass-patch'
                ? generator.createPatchGroup(this.wind)
                : generator.createBladeGroup(this.wind);
        }
        if (asset.generator?.startsWith('grass-hq-')) {
            const [{HighQualityGrass}, {MeadowGrass}] = await Promise.all([
                import('../Procedural/MeadowGrass/HighQualityGrass.js'),
                import('../Procedural/MeadowGrass/MeadowGrass.js')
            ]);
            signal.throwIfAborted();
            this.meadowGrassModule = MeadowGrass;
            return new HighQualityGrass().createPatchGroup(this.wind, {preset: asset.generator.slice('grass-hq-'.length)});
        }
        throw new Error(`Unbekannter prozeduraler Modell-Generator: ${asset.generator ?? asset.id}`);
    }

    /**
     * Collects all model asset keys currently referenced by props or scatter in the scene.
     * @returns {string[]}
     */
    getUsedModelKeys() {
        const used = new Set();
        if (this.props) {
            for (const child of this.props.children) {
                if (typeof child.userData?.projectAsset === 'string') {
                    used.add(child.userData.projectAsset);
                }
            }
        }
        if (this.scatter && Object.hasOwn(this.modelUrls, 'grass')) {
            used.add('grass');
        }
        return [...used];
    }

    /**
     * Returns a map of asset keys to fetchable URLs restricted to models used in the active scene.
     * @returns {Record<string, string>}
     */
    getUsedModelUrls() {
        const urls = {};
        for (const key of this.getUsedModelKeys()) {
            if (Object.hasOwn(this.modelUrls, key)) {
                urls[key] = this.modelUrls[key];
            }
        }
        return urls;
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
        if (this.meadowGrassModule) {
            this.meadowGrassModule.conformObjectToTerrain(target, this.terrain, this.shared);
            return;
        }
        void import('../Procedural/MeadowGrass/MeadowGrass.js').then(({MeadowGrass}) => {
            this.meadowGrassModule = MeadowGrass;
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
     * Synchronizes global wind uniforms and per-object wind material hooks across models and landscape.
     */
    syncWind() {
        this.wind.setSunDirection(this.getSunDirection());
        this.wind.syncUniforms();
        this.wind.syncObjectTree(this.props, this.shared);
        this.wind.syncObjectTree(this.terrain?.parent, this.shared);
    }

    /**
     * Returns whether continuous animation frames are needed (e.g. active GPU wind).
     * @returns {boolean}
     */
    get hasActiveAnimation() {
        return this.wind.isAnimated;
    }

    /**
     * Advances scene-level GPU shader animations such as global/local wind.
     * @param {number} timeSeconds Elapsed time in seconds.
     */
    updateAnimation(timeSeconds) {
        this.wind.setSunDirection(this.getSunDirection());
        this.wind.update(timeSeconds);
    }

    /**
     * Disposes previous template terrain, scatter batches, models, and resets default scene environment & lights.
     */
    clearTemplateResources() {
        this.templateGeneration += 1;
        this.pendingModels.clear();
        this.wind.reset();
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
        this.proceduralModels = {};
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
        this.resources.disposeObjects(this.scene, this.sources);
        this.sources = null;
        this.models = null;
        if (wasReady) {
            this.renderer?.dispose();
        }
        this.renderer?.domElement?.remove();
    }

}
