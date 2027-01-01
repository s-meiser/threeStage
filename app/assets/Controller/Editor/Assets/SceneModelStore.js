import {Group} from 'three';
import {AssetCatalog} from './AssetCatalog.js';
import {Models} from './Models.js';
import {Resources} from './Resources.js';

/**
 * Manages loaded GLB & procedural model sources, shared resource tracking,
 * lazy on-demand catalog downloads, and active-scene usage resolution.
 */
export class SceneModelStore {
    /** @type {WeakSet<object>} */
    shared = new WeakSet();
    /** @type {Group | null} */
    sources = null;
    /** @type {Record<string, Group> | null} */
    models = null;
    /** @type {Record<string, string | null>} */
    modelUrls = {};
    /** @type {Record<string, {generator: string, metaUrl: string | null}>} */
    proceduralModels = {};
    /** @type {AssetCatalog} */
    assetCatalog = new AssetCatalog();
    /** @type {Map<string, Promise<Group>>} */
    pendingModels = new Map();
    /** @type {typeof import('../Procedural/MeadowGrass/MeadowGrass.js').MeadowGrass | null} */
    meadowGrassModule = null;
    /** @type {typeof import('../Procedural/SpaceCloud/NebulaCloud.js').NebulaCloud | null} */
    nebulaCloudModule = null;
    /** @type {typeof import('../Procedural/SpaceSystem/StarSystem.js').StarSystem | null} */
    starSystemModule = null;
    /** @type {typeof import('../Procedural/SpaceGalaxy/PlanetDetail.js').PlanetDetail | null} */
    planetDetailModule = null;
    generation = 0;

    /**
     * @param {object} options Shared scene helpers.
     * @param {import('../Data/ProjectDocument.js').ProjectDocument} options.projectDocument Validator receiving dynamic model keys.
     * @param {import('../World/WindSystem.js').WindSystem} options.wind Active scene wind controller.
     * @param {AbortSignal} options.signal Scene lifecycle abort signal.
     */
    constructor({projectDocument, wind, signal}) {
        this.projectDocument = projectDocument;
        this.wind = wind;
        this.signal = signal;
        this.resources = new Resources();
        this.modelsLoader = new Models();
    }

    /**
     * Loads a template's GLB and procedural models in parallel.
     * @param {Record<string, string>} modelUrls Map of GLB asset keys to URLs.
     * @param {Record<string, {generator: string, metaUrl: string | null}>} proceduralModels Procedural descriptors.
     * @param {AbortSignal} [signal=this.signal] Cancellation signal.
     * @returns {Promise<{models: Record<string, Group>, sources: Group}>}
     */
    async loadTemplateModels(modelUrls, proceduralModels, signal = this.signal) {
        const [loadedModels, loadedProcedural] = await Promise.all([
            this.modelsLoader.loadModels(modelUrls, signal),
            this.loadProceduralModels(proceduralModels, signal)
        ]);
        for (const [key, model] of Object.entries(loadedProcedural.models)) {
            loadedModels.sources.add(model);
            loadedModels.models[key] = model;
        }
        return loadedModels;
    }

    /**
     * Installs newly loaded template models as the active store state and registers shared GPU resources.
     * @param {{models: Record<string, Group>, sources: Group}} loaded Combined GLB + procedural bundle.
     * @param {Record<string, string>} modelUrls Template GLB URLs.
     * @param {Record<string, {generator: string, metaUrl: string | null}>} proceduralModels Procedural entries.
     */
    installTemplateModels(loaded, modelUrls, proceduralModels) {
        this.modelUrls = {
            ...modelUrls,
            ...Object.fromEntries(
                Object.entries(proceduralModels ?? {}).map(([key, entry]) => [key, entry.metaUrl ?? null])
            )
        };
        this.proceduralModels = {...(proceduralModels ?? {})};
        this.sources = loaded.sources;
        this.models = loaded.models;
        this.shared = this.resources.sharedResources(loaded.sources);
        this.projectDocument.registerModelKeys(Object.keys(this.models));
    }

    /**
     * Loads a single model asset on demand and registers its shared resources for placement and export.
     * @param {string} assetId Unique asset identifier.
     * @param {string} [url] Optional explicit URL; resolved from the global AssetCatalog when omitted.
     * @param {AbortSignal} [signal=this.signal] Signal that cancels the request on scene disposal.
     * @returns {Promise<Group>}
     */
    async ensureModel(assetId, url, signal = this.signal) {
        if (this.models?.[assetId]) {
            return this.models[assetId];
        }
        if (this.pendingModels.has(assetId)) {
            return this.pendingModels.get(assetId);
        }

        const generation = this.generation;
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
            if (signal.aborted || generation !== this.generation) {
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
     * @param {import('./AssetCatalog.js').AssetEntry} asset Catalog entry with generator metadata.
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
        if (asset.generator === 'nebula-cloud') {
            const {NebulaCloud} = await import('../Procedural/SpaceCloud/NebulaCloud.js');
            signal.throwIfAborted();
            this.nebulaCloudModule = NebulaCloud;
            return new NebulaCloud().createCloudGroup();
        }
        if (asset.generator === 'star-system') {
            const {StarSystem} = await import('../Procedural/SpaceSystem/StarSystem.js');
            signal.throwIfAborted();
            this.starSystemModule = StarSystem;
            return new StarSystem().createSystemGroup();
        }
        if (asset.generator === 'galaxy-map') {
            const {GalaxyMap} = await import('../Procedural/SpaceGalaxy/GalaxyMap.js');
            signal.throwIfAborted();
            return new GalaxyMap().createGalaxyGroup();
        }
        if (asset.generator === 'planet-detail') {
            const {PlanetDetail} = await import('../Procedural/SpaceGalaxy/PlanetDetail.js');
            signal.throwIfAborted();
            this.planetDetailModule = PlanetDetail;
            return new PlanetDetail().createPlanetGroup();
        }
        throw new Error(`Unbekannter prozeduraler Modell-Generator: ${asset.generator ?? asset.id}`);
    }

    /**
     * Collects all model asset keys currently referenced by props or scatter in the scene.
     * @param {Group | null} props Active placed models group.
     * @param {import('../World/ScatterWorld.js').ScatterWorld | null} scatter Active scatter world.
     * @returns {string[]}
     */
    getUsedModelKeys(props, scatter) {
        const used = new Set();
        if (props) {
            for (const child of props.children) {
                if (typeof child.userData?.projectAsset === 'string') {
                    used.add(child.userData.projectAsset);
                }
            }
        }
        if (scatter && Object.hasOwn(this.modelUrls, 'grass')) {
            used.add('grass');
        }
        return [...used];
    }

    /**
     * Returns a map of asset keys to fetchable URLs restricted to models used in the active scene.
     * @param {Group | null} props Active placed models group.
     * @param {import('../World/ScatterWorld.js').ScatterWorld | null} scatter Active scatter world.
     * @returns {Record<string, string | null>}
     */
    getUsedModelUrls(props, scatter) {
        const urls = {};
        for (const key of this.getUsedModelKeys(props, scatter)) {
            if (Object.hasOwn(this.modelUrls, key)) {
                urls[key] = this.modelUrls[key];
            }
        }
        return urls;
    }

    /**
     * Disposes loaded source models and resets store maps when switching templates.
     */
    clear() {
        this.generation += 1;
        this.pendingModels.clear();
        if (this.sources) {
            this.resources.disposeObjects(this.sources);
            this.sources = null;
        }
        this.models = null;
        this.modelUrls = {};
        this.proceduralModels = {};
        this.shared = new WeakSet();
    }

}
