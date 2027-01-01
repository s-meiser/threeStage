import {Terrain} from '../Terrain/Terrain.js';
import {TemplateRegistry} from './TemplateRegistry.js';

export class TemplateLoader {

    constructor() {
        this.registry = new TemplateRegistry();
        this.terrainManager = new Terrain();
    }

    /**
     * Fetches a JSON file relative to a base URL.
     */
    async fetchJson(url, signal) {
        const response = await fetch(url, {signal});
        if (!response.ok) {
            throw new Error(`Vorlagendatei konnte nicht geladen werden: ${url}`);
        }
        return response.json();
    }

    /**
     * Loads a template manifest, resolves all referenced scene JSONs and model URLs, and builds a unified payload.
     */
    async load(templateId, signal) {
        const manifestUrl = this.registry.resolveManifestUrl(templateId);
        const manifest = await this.fetchJson(manifestUrl, signal);

        const sceneEntries = Object.entries(manifest.scenes ?? {});
        const loadedScenes = Object.fromEntries(await Promise.all(
            sceneEntries.map(async ([key, relativePath]) => [
                key,
                await this.fetchJson(new URL(relativePath, manifestUrl), signal)
            ])
        ));

        const modelUrls = Object.fromEntries(
            Object.entries(manifest.models ?? {}).map(([key, relativePath]) => [
                key,
                new URL(relativePath, manifestUrl).href
            ])
        );

        const proceduralModels = Object.fromEntries(
            Object.entries(manifest.proceduralModels ?? {}).map(([key, entry]) => [
                key,
                {
                    generator: entry.generator,
                    metaUrl: entry.meta ? new URL(entry.meta, manifestUrl).href : null
                }
            ])
        );

        const projectDocument = {
            ...(loadedScenes.project ?? {}),
            ...(loadedScenes.assets ? {assets: loadedScenes.assets} : {}),
            ...(loadedScenes.camera ? {camera: loadedScenes.camera} : {}),
            world: {
                environment: loadedScenes.environment ?? null,
                terrain: loadedScenes.terrain ?? null,
                objects: loadedScenes.objects ?? null
            },
            placements: loadedScenes.placements ?? null
        };

        const terrainMaterial = loadedScenes.terrainMaterial
            ? {
                ...loadedScenes.terrainMaterial,
                ...(loadedScenes.terrainMaterial.splatMap
                    ? {splatMapUrl: new URL(loadedScenes.terrainMaterial.splatMap, manifestUrl).href}
                    : {})
            }
            : null;

        const editorData = (loadedScenes.groups || loadedScenes.markers || loadedScenes.terrainOperations || terrainMaterial)
            ? {
                version: 1,
                groups: loadedScenes.groups ?? [],
                objects: loadedScenes.markers ?? [],
                terrain: loadedScenes.terrainOperations ?? [],
                ...(terrainMaterial ? {terrainMaterial} : {})
            }
            : undefined;

        return {
            manifest,
            terrainType: manifest.terrainType ?? 'flat',
            modelUrls,
            proceduralModels,
            projectDocument,
            editorData
        };
    }

    /**
     * Builds the terrain mesh matching the template's terrainType ('flat', 'waldweg', or 'none').
     * Returns null for terrain-free 3D space scenes.
     */
    async createTerrain(terrainType, signal, size) {
        if (terrainType === 'none') {
            signal.throwIfAborted();
            return null;
        }
        if (terrainType === 'waldweg') {
            const {WaldwegTerrain} = await import('./Waldweg/Terrain/WaldwegTerrain.js');
            signal.throwIfAborted();
            return new WaldwegTerrain().loadWaldwegTerrain(signal, size);
        }
        return this.terrainManager.loadFlatTerrain(signal, size);
    }

}
