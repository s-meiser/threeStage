import {Manifest} from '../Assets/Manifest.js';
import {CameraDocument} from './CameraDocument.js';
import {
    DOCUMENT_VERSION,
    ENVIRONMENT_FIELDS,
    PLACEMENT_FORMAT,
    PROJECT_FORMAT,
    PROJECTION_OVERRIDES,
    SCENE_ID,
    SUPPORTED_PROJECT_FORMATS,
    TERRAIN_LIMITS
} from './Constants.js';
import {SceneState} from './SceneState.js';

export class ProjectDocument {

    constructor() {
        this.manifest = new Manifest();
        this.cameraDocument = new CameraDocument();
        this.sceneState = new SceneState();
        this.supportedFormats = new Set(SUPPORTED_PROJECT_FORMATS);

        this.assetKeys = Object.fromEntries(
            Object.entries(this.manifest.getAssets()).map(([category, entries]) => [category, Object.keys(entries)])
        );
    }

    /**
     * Adds additional valid model keys (e.g. from the global asset catalog) to project validation.
     * @param {Iterable<string>} keys Model asset identifiers.
     */
    registerModelKeys(keys) {
        const merged = new Set(this.assetKeys.models ?? []);
        for (const key of keys) {
            if (typeof key === 'string' && key.trim().length > 0) {
                merged.add(key);
            }
        }
        this.assetKeys.models = [...merged];
    }

    /**
     * Captures the editor state in a serializable project document.
     */
    snapshotProject(scene, target, overrides) {
        const usedModels = scene.getUsedModelKeys?.();
        const assets = usedModels
            ? {...this.assetKeys, models: usedModels}
            : this.assetKeys;
        return {
            format: PROJECT_FORMAT,
            version: DOCUMENT_VERSION,
            scene: SCENE_ID,
            assets,
            camera: {
                ...this.cameraDocument.snapshotCamera(scene.camera.object, target),
                manualProjection: PROJECTION_OVERRIDES.filter((key) => Object.hasOwn(overrides, key))
            },
            world: this.sceneState.snapshotScene(scene),
            placements: scene.scatter ? scene.scatter.toDocument() : null
        };
    }

    /**
     * Checks a full project or a modular editor template before the world is validated against live assets.
     */
    validateProject(document = {}, editableTerrain = true) {
        if (!editableTerrain) {
            return this.validateFullProject(document);
        }
        if (document === null || typeof document !== 'object' || Array.isArray(document)) {
            throw new Error('Die Datei enthält kein unterstütztes Projekt.');
        }
        if (document.format !== undefined) {
            const supportedFormat = this.supportedFormats.has(document.format)
                || document.format === PLACEMENT_FORMAT;
            const validScene = typeof document.scene === 'string' && document.scene.trim().length > 0;
            if (!supportedFormat || document.version !== DOCUMENT_VERSION || !validScene) {
                throw new Error('Die Datei enthält kein unterstütztes Projekt.');
            }
        }

        const rawAssets = document.assets ?? (this.isAssetsTemplate(document) ? document : null);
        if (rawAssets !== null && !this.hasSupportedAssets(rawAssets, false)) {
            throw new Error('Die Datei verweist auf andere Projekt-Assets.');
        }

        const rawCamera = document.camera ?? (this.isCameraTemplate(document) ? document : null);
        const camera = rawCamera !== null ? this.readProjectCamera(rawCamera) : null;

        const rawTerrain = document.world?.terrain ?? document.terrain
            ?? (this.isTerrainTemplate(document) ? document : null);
        const terrain = rawTerrain !== null ? this.validateTerrain(rawTerrain) : null;

        const rawEnvironment = document.world?.environment ?? document.environment
            ?? (this.isEnvironmentTemplate(document) ? document : null);
        const rawObjects = document.world?.objects ?? document.objects
            ?? (this.isObjectsTemplate(document) ? document : null);
        if (rawObjects !== null && (!rawObjects || typeof rawObjects !== 'object' || Array.isArray(rawObjects))) {
            throw new Error('Die Datei enthält unvollständige Projektdaten.');
        }

        const placements = document.placements ?? (document.format === PLACEMENT_FORMAT ? document : null);

        const hasRecognizedContent = Object.keys(document).length === 0
            || this.supportedFormats.has(document.format)
            || document.format === PLACEMENT_FORMAT
            || rawAssets !== null || camera !== null || terrain !== null
            || rawEnvironment !== null || rawObjects !== null || placements !== null
            || document.world !== undefined || document.editor !== undefined;
        if (!hasRecognizedContent) {
            throw new Error('Die Datei enthält kein unterstütztes Projekt.');
        }

        return {
            camera,
            world: {
                environment: rawEnvironment,
                terrain,
                objects: rawObjects
            },
            placements
        };
    }

    /**
     * Enforces the complete published scene schema when procedural terrain editing is disabled.
     */
    validateFullProject(document) {
        const validScene = typeof document?.scene === 'string' && document.scene.trim().length > 0;
        if (!this.supportedFormats.has(document?.format) || document.version !== DOCUMENT_VERSION || !validScene) {
            throw new Error('Die Datei enthält kein unterstütztes Projekt.');
        }
        const {assets, world, placements} = document;
        if (!this.hasSupportedAssets(assets, true)) {
            throw new Error('Die Datei verweist auf andere Projekt-Assets.');
        }
        if (!placements || !world?.objects || typeof world.objects !== 'object' || Array.isArray(world.objects)) {
            throw new Error('Die Datei enthält unvollständige Projektdaten.');
        }
        return {camera: this.readProjectCamera(document.camera), world, placements};
    }

    /**
     * Validates camera values and optional manual projection overrides.
     */
    readProjectCamera(rawCamera) {
        const camera = this.cameraDocument.validateCamera(rawCamera);
        const manualProjection = rawCamera?.manualProjection ?? [];
        if (!Array.isArray(manualProjection) || new Set(manualProjection).size !== manualProjection.length
            || !manualProjection.every((key) => PROJECTION_OVERRIDES.includes(key))) {
            throw new Error('Die Datei enthält unvollständige Projektdaten.');
        }
        return {...camera, manualProjection};
    }

    /**
     * Validates procedural terrain dimensions and segment counts.
     */
    validateTerrain(rawTerrain) {
        const terrain = {};
        for (const [key, [min, max, step]] of Object.entries(TERRAIN_LIMITS)) {
            const value = rawTerrain?.[key];
            if (!Number.isFinite(value) || value < min || value > max || (step === 1 && !Number.isInteger(value))) {
                throw new Error('Die Datei enthält ungültige Geländeabmessungen oder Segmente.');
            }
            terrain[key] = value;
        }
        return terrain;
    }

    /**
     * Checks whether referenced asset keys exist in the manifest.
     */
    hasSupportedAssets(assets, exact) {
        if (!assets || typeof assets !== 'object' || Array.isArray(assets)) {
            return false;
        }
        if (exact) {
            return Object.keys(assets).length === Object.keys(this.assetKeys).length
                && Object.entries(this.assetKeys).every(([category, keys]) => (
                    Array.isArray(assets[category]) && assets[category].length === keys.length
                    && keys.every((key) => assets[category].includes(key))
                ));
        }
        return Object.entries(assets).every(([category, keys]) => (
            Object.hasOwn(this.assetKeys, category) && Array.isArray(keys)
            && keys.every((key) => this.assetKeys[category].includes(key))
        ));
    }

    /**
     * Checks whether a standalone JSON represents an assets template.
     */
    isAssetsTemplate(doc) {
        const keys = Object.keys(doc);
        return keys.length > 0 && keys.every((key) => Object.hasOwn(this.assetKeys, key));
    }

    /**
     * Checks whether a standalone JSON represents a camera template.
     */
    isCameraTemplate(doc) {
        return Object.hasOwn(doc, 'position') && Object.hasOwn(doc, 'target') && Object.hasOwn(doc, 'projection');
    }

    /**
     * Checks whether a standalone JSON represents a terrain dimensions template.
     */
    isTerrainTemplate(doc) {
        return Object.keys(TERRAIN_LIMITS).every((key) => Object.hasOwn(doc, key));
    }

    /**
     * Checks whether a standalone JSON represents an environment settings template.
     */
    isEnvironmentTemplate(doc) {
        return ENVIRONMENT_FIELDS.every((key) => Object.hasOwn(doc, key));
    }

    /**
     * Checks whether a standalone JSON represents a scene objects map template.
     */
    isObjectsTemplate(doc) {
        const entries = Object.values(doc);
        return !doc.format && entries.length > 0 && entries.every((entry) => (
            entry && typeof entry === 'object' && !Array.isArray(entry)
            && typeof entry.type === 'string' && Array.isArray(entry.position)
            && Array.isArray(entry.rotation) && Array.isArray(entry.scale)
        ));
    }

    /**
     * Keeps automatic projection fields responsive after reopening a project.
     */
    cameraOverrides(camera) {
        return Object.fromEntries(camera.manualProjection.map((key) => [key, camera.projection[key]]));
    }

    /**
     * Loads a project or template JSON document from a URL.
     */
    async loadProjectDocument(url, signal) {
        const response = await fetch(url, {signal});
        if (!response.ok) {
            throw new Error('Die Projektdatei konnte nicht geladen werden.');
        }
        return response.json();
    }

}
