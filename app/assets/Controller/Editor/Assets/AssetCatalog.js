import {ASSET_CATALOG_URL, HQ_MODEL_DIRECTORY, MODEL_DIRECTORY} from '../Data/Constants.js';

/**
 * Loads, caches, and queries global 3D model metadata from the asset catalog.
 */
export class AssetCatalog {
    /**
     * @typedef {object} AssetCategory
     * @property {string} id Unique category identifier.
     * @property {string} label Display label shown in the category sidebar.
     * @property {string} [icon] Optional Font Awesome icon class.
     */

    /**
     * @typedef {object} AssetEntry
     * @property {string} id Unique asset identifier used for scene serialization.
     * @property {'model' | 'procedural' | 'marker'} kind Asset type ('model' for GLB, 'procedural' for code-reconstructed models, 'marker' for waypoint pins).
     * @property {string | null} generator Optional procedural generator key (e.g. 'treea') when kind is 'procedural'.
     * @property {string} label Display name shown in the Asset Browser and layer tree.
     * @property {string} category Category identifier matching an AssetCategory.
     * @property {string | null} file File path relative to the model directory or absolute URL (null for built-in markers).
     * @property {string | null} url Resolved URL ready for fetch() (null for built-in markers).
     * @property {string | null} hqFile Optional uncompressed HQ GLB filename inside assets/models/hq/.
     * @property {string | null} hqUrl Optional endpoint URL for downloading the HQ GLB source model.
     * @property {number} height Target height in scene units when placing a 3D model.
     * @property {string} icon Font Awesome icon class rendered on the asset tile.
     * @property {string[]} tags Searchable keywords for the asset.
     * @property {string | null} thumbnail Optional preview thumbnail URL.
     */

    /** @type {AssetCategory[]} */
    categories = [];
    /** @type {AssetEntry[]} */
    assets = [];
    /** @type {Map<string, AssetEntry>} */
    assetsById = new Map();
    /** @type {Promise<AssetCatalog> | null} */
    loadingPromise = null;
    loaded = false;

    /**
     * @param {string} [catalogUrl=ASSET_CATALOG_URL] URL to the JSON catalog file.
     * @param {string} [modelDirectory=MODEL_DIRECTORY] Base path for relative web model files.
     * @param {string} [hqModelDirectory=HQ_MODEL_DIRECTORY] Base endpoint path for HQ source models.
     */
    constructor(catalogUrl = ASSET_CATALOG_URL, modelDirectory = MODEL_DIRECTORY, hqModelDirectory = HQ_MODEL_DIRECTORY) {
        this.catalogUrl = catalogUrl;
        this.modelDirectory = modelDirectory;
        this.hqModelDirectory = hqModelDirectory;
    }

    /**
     * Loads and normalizes the catalog JSON once, reusing any in-flight request.
     * @param {AbortSignal} [signal] Optional signal to cancel the fetch.
     * @returns {Promise<AssetCatalog>}
     */
    async load(signal) {
        if (this.loaded) {
            return this;
        }
        if (!this.loadingPromise) {
            this.loadingPromise = this.fetchCatalog(signal).catch((error) => {
                this.loadingPromise = null;
                throw error;
            });
        }
        return this.loadingPromise;
    }

    /**
     * Fetches and parses the raw catalog JSON document.
     * @param {AbortSignal} [signal] Optional abort signal.
     * @returns {Promise<AssetCatalog>}
     */
    async fetchCatalog(signal) {
        const response = await fetch(this.catalogUrl, {signal, cache: 'no-cache'});
        if (!response.ok) {
            throw new Error(`Asset-Katalog konnte nicht geladen werden (${response.status}).`);
        }
        const data = await response.json();
        this.setCatalogData(data);
        return this;
    }

    /**
     * Populates categories and normalized asset entries from parsed catalog JSON.
     * @param {{categories?: Array<object>, assets?: Array<object>}} data Parsed catalog payload.
     */
    setCatalogData(data) {
        this.categories = Array.isArray(data?.categories)
            ? data.categories
                .filter((entry) => entry && typeof entry.id === 'string' && typeof entry.label === 'string')
                .map(({id, label, icon = 'fa-solid fa-folder'}) => ({id, label, icon}))
            : [];

        this.assets = Array.isArray(data?.assets)
            ? data.assets
                .filter((entry) => {
                    if (!entry || typeof entry.id !== 'string') {
                        return false;
                    }
                    const kind = entry.kind === 'marker' || entry.kind === 'procedural' ? entry.kind : 'model';
                    return kind === 'marker'
                        || typeof entry.file === 'string'
                        || (kind === 'procedural' && typeof entry.generator === 'string');
                })
                .map((entry) => {
                    const kind = entry.kind === 'marker' || entry.kind === 'procedural' ? entry.kind : 'model';
                    const file = kind !== 'marker' && typeof entry.file === 'string' ? entry.file : null;
                    const hqFile = kind === 'model' && typeof entry.hqFile === 'string' && entry.hqFile.trim()
                        ? entry.hqFile.trim()
                        : null;
                    const generator = kind === 'procedural' && typeof entry.generator === 'string' && entry.generator.trim()
                        ? entry.generator.trim()
                        : null;
                    return {
                        id: entry.id,
                        kind,
                        generator,
                        label: typeof entry.label === 'string' ? entry.label : entry.id,
                        category: typeof entry.category === 'string' ? entry.category : 'uncategorized',
                        file,
                        url: file ? this.resolveAssetUrl(file) : null,
                        hqFile,
                        hqUrl: hqFile ? this.resolveAssetUrl(hqFile, this.hqModelDirectory) : null,
                        height: Number.isFinite(entry.height) && entry.height > 0 ? entry.height : 1,
                        icon: typeof entry.icon === 'string' ? entry.icon : 'fa-solid fa-cube',
                        tags: Array.isArray(entry.tags) ? entry.tags.filter((tag) => typeof tag === 'string') : [],
                        thumbnail: typeof entry.thumbnail === 'string' ? entry.thumbnail : null
                    };
                })
            : [];

        this.assetsById = new Map(this.assets.map((asset) => [asset.id, asset]));
        this.loaded = true;
    }

    /**
     * Resolves a catalog file entry to a fetchable URL.
     * @param {string} file Relative path inside the base directory or absolute URL.
     * @param {string} [directory=this.modelDirectory] Base directory or endpoint URL.
     * @returns {string}
     */
    resolveAssetUrl(file, directory = this.modelDirectory) {
        if (/^(?:https?:)?\//.test(file)) {
            return file;
        }
        const base = directory.endsWith('/') ? directory : `${directory}/`;
        return `${base}${file.replace(/^\/+/, '')}`;
    }

    /**
     * Returns all registered asset categories.
     * @returns {AssetCategory[]}
     */
    getCategories() {
        return this.categories;
    }

    /**
     * Returns all registered catalog assets.
     * @returns {AssetEntry[]}
     */
    getAssets() {
        return this.assets;
    }

    /**
     * Returns all placeable 3D model assets (both GLB models and procedural reconstructions, excluding markers).
     * @returns {AssetEntry[]}
     */
    getModelAssets() {
        return this.assets.filter((asset) => asset.kind === 'model' || asset.kind === 'procedural');
    }

    /**
     * Looks up a single catalog asset by its unique identifier.
     * @param {string} id Asset identifier.
     * @returns {AssetEntry | undefined}
     */
    getAsset(id) {
        return this.assetsById.get(id);
    }

    /**
     * Counts assets per category identifier.
     * @returns {Map<string, number>}
     */
    countByCategory() {
        const counts = new Map();
        for (const asset of this.assets) {
            counts.set(asset.category, (counts.get(asset.category) ?? 0) + 1);
        }
        return counts;
    }

    /**
     * Filters assets by category and optional free-text search query.
     * @param {{category?: string, query?: string}} [criteria] Active filter state.
     * @returns {AssetEntry[]}
     */
    filter({category = 'all', query = ''} = {}) {
        const normalizedQuery = query.trim().toLowerCase();
        return this.assets.filter((asset) => {
            if (category !== 'all' && asset.category !== category) {
                return false;
            }
            if (!normalizedQuery) {
                return true;
            }
            const haystack = [asset.label, asset.id, asset.category, ...asset.tags].join(' ').toLowerCase();
            return haystack.includes(normalizedQuery);
        });
    }
}
