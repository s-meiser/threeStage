import {ProjectDocument} from '../Data/ProjectDocument.js';
import {TerrainMaterialCatalog} from '../Terrain/TerrainMaterialCatalog.js';
import {ZipArchive} from './ZipArchive.js';

export class TemplateExporter {

    constructor() {
        this.projectDocument = new ProjectDocument();
    }

    /**
     * Packages the active scene, modular procedural JSON files, and used GLB models into a template ZIP archive.
     * In 'web' mode, compressed WebP GLBs and procedural terrain JSONs are exported without a baked terrain GLB.
     * In 'hq' mode, uncompressed HQ GLB sources (where available) and a baked Models/terrain.glb are included.
     * @param {object} options Export context and quality preset.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} options.scene Active scene instance.
     * @param {import('three').Vector3} options.target Orbit camera target.
     * @param {object} options.projectionOverrides Manual camera projection overrides.
     * @param {import('../Data/SceneGroups.js').SceneGroups | null} options.groups Custom layer groups.
     * @param {import('../Data/SceneObjects.js').SceneObjects} options.objects Waypoint markers store.
     * @param {import('../Terrain/TerrainOperations.js').TerrainOperations} options.terrainOperations Terrain modifiers store.
     * @param {AbortSignal} options.signal Cancels export fetches if the editor closes.
     * @param {'web' | 'hq'} [options.quality='web'] Export quality preset.
     * @returns {Promise<Blob>}
     */
    async exportZip({scene, target, projectionOverrides, groups, objects, terrainOperations, signal, quality = 'web'}) {
        const isHq = quality === 'hq';
        const snapshot = this.projectDocument.snapshotProject(scene, target, projectionOverrides);
        const zip = new ZipArchive();

        const scenesManifest = {
            project: 'Scenes/project.json',
            assets: 'Scenes/assets.json',
            camera: 'Scenes/camera.json',
            environment: 'Scenes/environment.json',
            terrain: 'Scenes/terrain.json',
            objects: 'Scenes/objects.json',
            groups: 'Scenes/groups.json',
            markers: 'Scenes/markers.json',
            terrainOperations: 'Scenes/terrainOperations.json'
        };

        zip.addJson('Scenes/project.json', {
            format: snapshot.format,
            version: snapshot.version,
            scene: snapshot.scene
        });
        zip.addJson('Scenes/assets.json', snapshot.assets);
        zip.addJson('Scenes/camera.json', snapshot.camera);
        zip.addJson('Scenes/environment.json', snapshot.world.environment);
        zip.addJson('Scenes/terrain.json', snapshot.world.terrain);
        zip.addJson('Scenes/objects.json', snapshot.world.objects);
        zip.addJson('Scenes/groups.json', groups?.toDocument() ?? []);
        zip.addJson('Scenes/markers.json', objects.toDocument().objects);
        zip.addJson('Scenes/terrainOperations.json', terrainOperations.toDocument());

        if (snapshot.placements) {
            scenesManifest.placements = 'Scenes/placements.json';
            zip.addJson('Scenes/placements.json', snapshot.placements);
        }

        const terrainMaterial = TerrainMaterialCatalog.snapshotMaterial(scene.terrain, {includeSplatDataUrl: false});
        if (terrainMaterial) {
            const terrainController = TerrainMaterialCatalog.getController(scene.terrain);
            if (terrainController?.splatPainted) {
                signal.throwIfAborted();
                const splatBlob = await TerrainMaterialCatalog.exportSplatBlob(scene.terrain);
                signal.throwIfAborted();
                if (splatBlob) {
                    await zip.addBinary('Terrain/splatMap.png', splatBlob);
                    terrainMaterial.splatMap = 'Terrain/splatMap.png';
                }
            }
            scenesManifest.terrainMaterial = 'Scenes/terrainMaterial.json';
            zip.addJson('Scenes/terrainMaterial.json', terrainMaterial);
        }

        if (scene.assetCatalog && !scene.assetCatalog.loaded) {
            try {
                await scene.assetCatalog.load(signal);
            } catch (error) {
                if (signal.aborted) {
                    throw error;
                }
            }
        }

        const modelsManifest = {};
        const proceduralModelsManifest = {};
        const modelUrls = this.resolveExportModelUrls(scene, quality);
        for (const [key, entry] of Object.entries(modelUrls)) {
            signal.throwIfAborted();
            const proceduralEntry = scene.proceduralModels?.[key] ?? null;
            const catalogAsset = scene.assetCatalog?.getAsset(key);
            if (proceduralEntry || catalogAsset?.kind === 'procedural') {
                const metaUrl = proceduralEntry?.metaUrl ?? (Array.isArray(entry) ? entry[0] : entry) ?? null;
                const generator = proceduralEntry?.generator ?? catalogAsset?.generator ?? key;
                if (!metaUrl) {
                    proceduralModelsManifest[key] = {generator, meta: null};
                    continue;
                }
                const exported = await this.addProceduralPackage(zip, key, {generator}, metaUrl, signal);
                if (exported) {
                    proceduralModelsManifest[key] = exported;
                }
                continue;
            }
            const candidates = Array.isArray(entry) ? entry : [entry];
            for (const url of candidates) {
                if (!url) {
                    continue;
                }
                const response = await fetch(url, {signal});
                if (response.ok) {
                    const fileName = new URL(url, window.location.origin).pathname.split('/').pop() || `${key}.glb`;
                    await zip.addBinary(`Models/${fileName}`, await response.arrayBuffer());
                    modelsManifest[key] = `Models/${fileName}`;
                    break;
                }
            }
        }

        let terrainModel = null;
        if (isHq && scene.terrain) {
            signal.throwIfAborted();
            const {TerrainExport} = await import('./TerrainExport.js');
            signal.throwIfAborted();
            const terrainBlob = await new TerrainExport().exportTerrain(scene.terrain);
            signal.throwIfAborted();
            await zip.addBinary('Models/terrain.glb', terrainBlob);
            terrainModel = 'Models/terrain.glb';
        }

        zip.addJson('template.json', {
            id: scene.templateId ?? 'custom-template',
            name: scene.templateName ?? 'Exportierte Vorlage',
            description: isHq
                ? 'Aus dem 3D-Editor exportiertes HQ-Archiv'
                : 'Aus dem 3D-Editor exportierte Web-Vorlage',
            exportQuality: isHq ? 'hq' : 'web',
            terrainType: scene.terrainType ?? 'flat',
            ...(terrainModel ? {terrainModel} : {}),
            scenes: scenesManifest,
            models: modelsManifest,
            ...(Object.keys(proceduralModelsManifest).length > 0 ? {proceduralModels: proceduralModelsManifest} : {})
        });

        return zip.toBlob();
    }

    /**
     * Packages a procedural model's metadata JSON, binary parameters, and textures into Procedural/<folder>/ in the ZIP.
     * @param {ZipArchive} zip Target ZIP archive builder.
     * @param {string} key Asset identifier.
     * @param {{generator?: string}} asset Procedural model descriptor.
     * @param {string} metaUrl Fetchable URL to the procedural asset's metadata JSON.
     * @param {AbortSignal} signal Cancels downloads if the editor closes.
     * @returns {Promise<{generator: string, meta: string} | null>}
     */
    async addProceduralPackage(zip, key, asset, metaUrl, signal) {
        const resolvedMetaUrl = new URL(metaUrl, window.location.origin);
        const metaResponse = await fetch(resolvedMetaUrl, {signal});
        if (!metaResponse.ok) {
            return null;
        }
        const meta = await metaResponse.json();
        const folderName = (asset.generator || key).replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
        const zipPrefix = `Procedural/${folderName}`;
        const metaFileName = resolvedMetaUrl.pathname.split('/').pop() || `${folderName}-meta.json`;
        const metaZipPath = `${zipPrefix}/${metaFileName}`;
        zip.addJson(metaZipPath, meta);

        const filesToBundle = [
            ...(meta.parametersFile ? [meta.parametersFile] : []),
            ...(Array.isArray(meta.textures) ? meta.textures : [])
        ];
        for (const relativePath of filesToBundle) {
            signal.throwIfAborted();
            const normalizedPath = String(relativePath).replace(/^\/+/, '');
            const fileResponse = await fetch(new URL(relativePath, resolvedMetaUrl), {signal});
            if (fileResponse.ok) {
                await zip.addBinary(`${zipPrefix}/${normalizedPath}`, await fileResponse.arrayBuffer());
            }
        }

        return {
            generator: asset.generator ?? key,
            meta: metaZipPath
        };
    }

    /**
     * Collects fetchable URLs only for model assets actually referenced in the exported scene.
     * In 'hq' mode, prefers catalog HQ endpoints with automatic fallback to the web-optimized URL.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} scene Active scene instance.
     * @param {'web' | 'hq'} [quality='web'] Export quality preset.
     * @returns {Record<string, string | string[]>}
     */
    resolveExportModelUrls(scene, quality = 'web') {
        const webUrls = typeof scene.getUsedModelUrls === 'function'
            ? scene.getUsedModelUrls()
            : this.collectFallbackModelUrls(scene);

        if (quality !== 'hq') {
            return webUrls;
        }

        const resolved = {};
        for (const [key, webUrl] of Object.entries(webUrls)) {
            if (scene.proceduralModels?.[key]) {
                resolved[key] = scene.proceduralModels[key].metaUrl ?? null;
                continue;
            }
            const hqUrl = scene.assetCatalog?.getAsset(key)?.hqUrl ?? null;
            resolved[key] = hqUrl ? [hqUrl, webUrl] : webUrl;
        }
        return resolved;
    }

    /**
     * Fallback URL resolution when a scene mock does not implement getUsedModelUrls().
     * @param {object} scene Scene-like object.
     * @returns {Record<string, string>}
     */
    collectFallbackModelUrls(scene) {
        const urls = scene.modelUrls ?? {};
        const used = new Set();
        for (const child of scene.props?.children ?? []) {
            if (typeof child.userData?.projectAsset === 'string') {
                used.add(child.userData.projectAsset);
            }
        }
        if (scene.scatter && Object.hasOwn(urls, 'grass')) {
            used.add('grass');
        }
        return Object.fromEntries(
            Object.entries(urls).filter(([key]) => used.has(key))
        );
    }

}
