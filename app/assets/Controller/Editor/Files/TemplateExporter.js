import {MULTI_SCENE_PROJECT_FORMAT, DOCUMENT_VERSION} from '../Data/Constants.js';
import {ProjectBridgeClient} from '../Data/ProjectBridgeClient.js';
import {ProjectDocument} from '../Data/ProjectDocument.js';
import {TerrainMaterialCatalog} from '../Terrain/TerrainMaterialCatalog.js';
import {WebAppBundleBuilder} from './WebAppBundleBuilder.js';
import {ZipArchive} from './ZipArchive.js';

export class TemplateExporter {

    constructor() {
        this.projectDocument = new ProjectDocument();
        this.webAppBuilder = new WebAppBundleBuilder();
    }

    /**
     * Decodes a base64 PNG/WebP data URL into a binary Uint8Array for direct ZIP bundling.
     * @param {string} dataUrl Encoded data URL.
     * @returns {Uint8Array | null}
     */
    decodeDataUrl(dataUrl) {
        const commaIndex = typeof dataUrl === 'string' ? dataUrl.indexOf(',') : -1;
        if (commaIndex === -1) {
            return null;
        }
        try {
            const binary = atob(dataUrl.slice(commaIndex + 1));
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
                bytes[i] = binary.charCodeAt(i);
            }
            return bytes;
        } catch {
            return null;
        }
    }

    /**
     * Packages the active scene (or complete multi-scene project), modular JSON files, and used GLB models into a ZIP archive.
     * Single-scene projects preserve the root `template.json` layout alongside `project.json`.
     * Multi-scene projects write `project.json` at root and each scene into `Scenes/<sceneId>/` with shared `Models/`.
     * @param {object} options Export context and quality preset.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} options.scene Active scene instance.
     * @param {import('three').Vector3} options.target Orbit camera target.
     * @param {object} options.projectionOverrides Manual camera projection overrides.
     * @param {import('../Data/SceneGroups.js').SceneGroups | null} options.groups Custom layer groups.
     * @param {import('../Data/SceneObjects.js').SceneObjects} options.objects Waypoint markers store.
     * @param {import('../Terrain/TerrainOperations.js').TerrainOperations} options.terrainOperations Terrain modifiers store.
     * @param {import('../Data/ProjectWorkspace.js').ProjectWorkspace | null} [options.projectWorkspace=null] Optional multi-scene project store.
     * @param {AbortSignal} options.signal Cancels export fetches if the editor closes.
     * @param {'web' | 'hq'} [options.quality='web'] Export quality preset.
     * @returns {Promise<Blob>}
     */
    async exportZip({
        scene,
        target,
        projectionOverrides,
        groups,
        objects,
        terrainOperations,
        animationStore = null,
        scriptStore = null,
        projectWorkspace = null,
        signal,
        quality = 'web',
        appNameOverride = null
    }) {
        const zip = new ZipArchive();
        if (scene.assetCatalog && !scene.assetCatalog.loaded) {
            try {
                await scene.assetCatalog.load(signal);
            } catch (error) {
                if (signal.aborted) {
                    throw error;
                }
            }
        }

        const isWebApp = quality === 'webapp';
        const workspaceScenes = projectWorkspace?.listScenes() ?? [];
        if (workspaceScenes.length > 1) {
            return this.exportMultiSceneZip({
                zip,
                scene,
                target,
                projectionOverrides,
                groups,
                objects,
                terrainOperations,
                animationStore,
                scriptStore,
                projectWorkspace,
                signal,
                quality,
                appNameOverride
            });
        }

        const isHq = quality === 'hq';
        const snapshot = this.projectDocument.snapshotProject(scene, target, projectionOverrides);
        const scenesManifest = await this.writeSceneDataToZip({
            zip,
            prefix: '',
            snapshot,
            groups: groups?.toDocument() ?? [],
            markers: objects.toDocument().objects,
            terrainOperations: terrainOperations.toDocument(),
            animation: animationStore?.hasTracks() ? animationStore.toDocument() : null,
            scripts: scriptStore?.hasScripts() ? scriptStore.toDocument() : null,
            liveTerrain: scene.terrain,
            storedTerrainMaterial: null,
            signal
        });

        const {modelsManifest, proceduralModelsManifest} = await this.bundleModels({
            zip,
            scene,
            modelUrls: this.resolveExportModelUrls(scene, quality),
            modelPathPrefix: 'Models/',
            proceduralPathPrefix: 'Procedural/',
            signal
        });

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

        const activeEntry = projectWorkspace?.getActiveScene() ?? null;
        const sceneId = activeEntry?.id ?? scene.templateId ?? 'custom-template';
        const sceneName = activeEntry?.name ?? scene.templateName ?? 'Exportierte Vorlage';

        zip.addJson('template.json', {
            id: sceneId,
            name: sceneName,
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

        const bridgeManifest = await this.bundleBridgeFiles({
            zip,
            bridge: projectWorkspace?.bridge ?? null,
            signal
        });

        zip.addJson('project.json', {
            format: MULTI_SCENE_PROJECT_FORMAT,
            version: DOCUMENT_VERSION,
            id: projectWorkspace?.id ?? sceneId,
            name: projectWorkspace?.name ?? sceneName,
            exportQuality: isHq ? 'hq' : 'web',
            startSceneId: sceneId,
            ...(bridgeManifest ? {bridge: bridgeManifest} : {}),
            scenes: [{
                id: sceneId,
                name: sceneName,
                template: 'template.json',
                terrainType: scene.terrainType ?? 'flat'
            }]
        });

        if (isWebApp) {
            await this.webAppBuilder.appendToZip({
                zip,
                appName: appNameOverride || projectWorkspace?.name || sceneName,
                appId: projectWorkspace?.id ?? sceneId,
                includePbrTerrain: Boolean(scenesManifest.terrainMaterial),
                signal
            });
        }

        return zip.toBlob();
    }

    /**
     * Packages a multi-scene project with `project.json` at root, per-scene folders under `Scenes/<id>/`,
     * and deduplicated shared models under `Models/`.
     * @param {object} options Export context.
     * @returns {Promise<Blob>}
     */
    async exportMultiSceneZip({
        zip,
        scene,
        target,
        projectionOverrides,
        groups,
        objects,
        terrainOperations,
        animationStore = null,
        scriptStore = null,
        projectWorkspace,
        signal,
        quality,
        appNameOverride = null
    }) {
        const isHq = quality === 'hq';
        const activeEntry = projectWorkspace.getActiveScene();
        const activeSnapshot = this.projectDocument.snapshotProject(scene, target, projectionOverrides);

        // Collect all referenced model URLs across every scene in the project so Models/ is shared cleanly.
        const combinedModelUrls = {...this.resolveExportModelUrls(scene, quality)};
        for (const entry of projectWorkspace.listScenes()) {
            const keys = entry.snapshot?.assets?.models ?? [];
            for (const key of keys) {
                if (Object.hasOwn(combinedModelUrls, key)) {
                    continue;
                }
                const catalogAsset = scene.assetCatalog?.getAsset(key);
                if (!catalogAsset) {
                    continue;
                }
                if (catalogAsset.kind === 'procedural') {
                    combinedModelUrls[key] = catalogAsset.url ?? null;
                } else {
                    const hqUrl = isHq ? (catalogAsset.hqUrl ?? null) : null;
                    combinedModelUrls[key] = hqUrl ? [hqUrl, catalogAsset.url] : catalogAsset.url;
                }
            }
        }

        const {modelsManifest: sharedModels, proceduralModelsManifest: sharedProcedural} = await this.bundleModels({
            zip,
            scene,
            modelUrls: combinedModelUrls,
            modelPathPrefix: 'Models/',
            proceduralPathPrefix: 'Procedural/',
            signal
        });

        const projectScenesManifest = [];
        for (const entry of projectWorkspace.listScenes()) {
            signal.throwIfAborted();
            const isActive = entry.id === activeEntry.id;
            const folder = `Scenes/${entry.id}`;
            const snapshot = isActive ? activeSnapshot : entry.snapshot;
            const editorData = snapshot?.editor ?? {};

            const scenesManifest = snapshot
                ? await this.writeSceneDataToZip({
                    zip,
                    prefix: `${folder}/`,
                    snapshot,
                    groups: isActive ? (groups?.toDocument() ?? []) : (editorData.groups ?? []),
                    markers: isActive ? objects.toDocument().objects : (editorData.objects ?? []),
                    terrainOperations: isActive ? terrainOperations.toDocument() : (editorData.terrain ?? []),
                    animation: isActive
                        ? (animationStore?.hasTracks() ? animationStore.toDocument() : null)
                        : (editorData.animation ?? null),
                    scripts: isActive
                        ? (scriptStore?.hasScripts() ? scriptStore.toDocument() : null)
                        : (editorData.scripts ?? null),
                    liveTerrain: isActive ? scene.terrain : null,
                    storedTerrainMaterial: isActive ? null : (editorData.terrainMaterial ?? null),
                    signal
                })
                : {};

            let terrainModel = null;
            if (isHq && isActive && scene.terrain) {
                const {TerrainExport} = await import('./TerrainExport.js');
                signal.throwIfAborted();
                const terrainBlob = await new TerrainExport().exportTerrain(scene.terrain);
                signal.throwIfAborted();
                await zip.addBinary(`${folder}/Models/terrain.glb`, terrainBlob);
                terrainModel = 'Models/terrain.glb';
            }

            const usedKeys = new Set(snapshot?.assets?.models ?? []);
            const sceneModels = Object.fromEntries(
                Object.entries(sharedModels)
                    .filter(([key]) => usedKeys.has(key))
                    .map(([key, zipPath]) => [key, `../../${zipPath}`])
            );
            const sceneProcedural = Object.fromEntries(
                Object.entries(sharedProcedural)
                    .filter(([key]) => usedKeys.has(key))
                    .map(([key, desc]) => [key, {
                        generator: desc.generator,
                        meta: desc.meta ? `../../${desc.meta}` : null
                    }])
            );

            const terrainType = isActive ? (scene.terrainType ?? 'flat') : (entry.terrainType ?? 'flat');
            zip.addJson(`${folder}/template.json`, {
                id: entry.id,
                name: entry.name,
                exportQuality: isHq ? 'hq' : 'web',
                terrainType,
                ...(terrainModel ? {terrainModel} : {}),
                scenes: scenesManifest,
                models: sceneModels,
                ...(Object.keys(sceneProcedural).length > 0 ? {proceduralModels: sceneProcedural} : {})
            });

            projectScenesManifest.push({
                id: entry.id,
                name: entry.name,
                template: `${folder}/template.json`,
                terrainType
            });
        }

        const bridgeManifest = await this.bundleBridgeFiles({
            zip,
            bridge: projectWorkspace?.bridge ?? null,
            signal
        });

        zip.addJson('project.json', {
            format: MULTI_SCENE_PROJECT_FORMAT,
            version: DOCUMENT_VERSION,
            id: projectWorkspace.id,
            name: projectWorkspace.name,
            exportQuality: isHq ? 'hq' : 'web',
            startSceneId: projectWorkspace.startSceneId,
            ...(bridgeManifest ? {bridge: bridgeManifest} : {}),
            scenes: projectScenesManifest
        });

        if (quality === 'webapp') {
            const hasPbr = zip.entries.some((entry) => entry.path.endsWith('terrainMaterial.json'));
            await this.webAppBuilder.appendToZip({
                zip,
                appName: appNameOverride || projectWorkspace.name,
                appId: projectWorkspace.id,
                includePbrTerrain: hasPbr,
                signal
            });
        }

        return zip.toBlob();
    }

    /**
     * Writes one scene's modular JSON files and optional hand-painted splatMap PNG into the ZIP under `prefix`.
     * @param {object} options Scene export data.
     * @returns {Promise<Record<string, string>>} Relative scene manifest paths.
     */
    async writeSceneDataToZip({
        zip,
        prefix,
        snapshot,
        groups,
        markers,
        terrainOperations,
        animation = null,
        scripts = null,
        liveTerrain,
        storedTerrainMaterial,
        signal
    }) {
        const scenesManifest = {
            project: 'Scenes/project.json',
            assets: 'Scenes/assets.json',
            camera: 'Scenes/camera.json',
            environment: 'Scenes/environment.json',
            objects: 'Scenes/objects.json',
            groups: 'Scenes/groups.json',
            markers: 'Scenes/markers.json',
            terrainOperations: 'Scenes/terrainOperations.json'
        };

        zip.addJson(`${prefix}Scenes/project.json`, {
            format: snapshot.format,
            version: snapshot.version,
            scene: snapshot.scene
        });
        zip.addJson(`${prefix}Scenes/assets.json`, snapshot.assets);
        zip.addJson(`${prefix}Scenes/camera.json`, snapshot.camera);
        zip.addJson(`${prefix}Scenes/environment.json`, snapshot.world.environment);
        if (snapshot.world.terrain !== null && snapshot.world.terrain !== undefined) {
            scenesManifest.terrain = 'Scenes/terrain.json';
            zip.addJson(`${prefix}Scenes/terrain.json`, snapshot.world.terrain);
        }
        zip.addJson(`${prefix}Scenes/objects.json`, snapshot.world.objects);
        zip.addJson(`${prefix}Scenes/groups.json`, groups ?? []);
        zip.addJson(`${prefix}Scenes/markers.json`, markers ?? []);
        zip.addJson(`${prefix}Scenes/terrainOperations.json`, terrainOperations ?? []);

        if (snapshot.placements) {
            scenesManifest.placements = 'Scenes/placements.json';
            zip.addJson(`${prefix}Scenes/placements.json`, snapshot.placements);
        }

        if (animation && Array.isArray(animation.clips) && animation.clips.some((clip) => clip.tracks?.length > 0)) {
            scenesManifest.animation = 'Scenes/animation.json';
            zip.addJson(`${prefix}Scenes/animation.json`, animation);
        }

        if (scripts && Array.isArray(scripts.scripts) && scripts.scripts.length > 0) {
            scenesManifest.scripts = 'Scenes/scripts.json';
            zip.addJson(`${prefix}Scenes/scripts.json`, scripts);
        }

        if (liveTerrain) {
            const terrainMaterial = TerrainMaterialCatalog.snapshotMaterial(liveTerrain, {includeSplatDataUrl: false});
            if (terrainMaterial) {
                const terrainController = TerrainMaterialCatalog.getController(liveTerrain);
                if (terrainController?.splatPainted) {
                    signal.throwIfAborted();
                    const splatBlob = await TerrainMaterialCatalog.exportSplatBlob(liveTerrain);
                    signal.throwIfAborted();
                    if (splatBlob) {
                        await zip.addBinary(`${prefix}Terrain/splatMap.png`, splatBlob);
                        terrainMaterial.splatMap = 'Terrain/splatMap.png';
                    }
                }
                scenesManifest.terrainMaterial = 'Scenes/terrainMaterial.json';
                zip.addJson(`${prefix}Scenes/terrainMaterial.json`, terrainMaterial);
            }
        } else if (storedTerrainMaterial) {
            const {splatDataUrl, ...cleanMaterial} = storedTerrainMaterial;
            if (splatDataUrl) {
                const bytes = this.decodeDataUrl(splatDataUrl);
                if (bytes) {
                    await zip.addBinary(`${prefix}Terrain/splatMap.png`, bytes);
                    cleanMaterial.splatMap = 'Terrain/splatMap.png';
                }
            }
            scenesManifest.terrainMaterial = 'Scenes/terrainMaterial.json';
            zip.addJson(`${prefix}Scenes/terrainMaterial.json`, cleanMaterial);
        }

        return scenesManifest;
    }

    /**
     * Fetches and bundles all `src/` and `assets/` files from a connected Project Bridge folder
     * into `bridge/` inside the ZIP archive so exported PWAs and Android APKs run 100% offline.
     * @param {{zip: ZipArchive, bridge: object | null, signal: AbortSignal}} options Bridge export options.
     * @returns {Promise<{slug: string, name: string, entryModule: string, assetsDir: string} | null>}
     */
    async bundleBridgeFiles({zip, bridge, signal}) {
        if (!bridge?.slug) {
            return null;
        }
        const client = new ProjectBridgeClient();
        let loaded = null;
        try {
            loaded = await client.loadProject(bridge.slug, signal);
        } catch (error) {
            if (signal.aborted) {
                throw error;
            }
            return null;
        }
        const files = Array.isArray(loaded?.bundleFiles) ? loaded.bundleFiles : [];
        for (const relPath of files) {
            signal.throwIfAborted();
            const url = ProjectBridgeClient.buildFileUrl(bridge.slug, relPath);
            const res = await fetch(url, {cache: 'no-store', signal});
            if (!res.ok) {
                continue;
            }
            const buffer = await res.arrayBuffer();
            await zip.addBinary(`bridge/${relPath}`, new Uint8Array(buffer));
        }

        const entryRel = String(loaded?.manifest?.entryModule || bridge.entryModule || 'src/main.js').replace(/^\/+/, '');
        const assetsRel = String(loaded?.manifest?.assetsDir || bridge.assetsDir || 'assets').replace(/^\/+/, '');
        return {
            slug: bridge.slug,
            name: loaded?.manifest?.name || bridge.name || bridge.slug,
            entryModule: `bridge/${entryRel}`,
            assetsDir: `bridge/${assetsRel}`
        };
    }

    /**
     * Downloads and bundles GLB and procedural models into the ZIP archive.
     * @param {object} options Model bundling parameters.
     * @returns {Promise<{modelsManifest: Record<string, string>, proceduralModelsManifest: Record<string, object>}>}
     */
    async bundleModels({zip, scene, modelUrls, modelPathPrefix, proceduralPathPrefix, signal}) {
        const modelsManifest = {};
        const proceduralModelsManifest = {};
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
                const exported = await this.addProceduralPackage(zip, key, {generator}, metaUrl, signal, proceduralPathPrefix);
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
                    await zip.addBinary(`${modelPathPrefix}${fileName}`, await response.arrayBuffer());
                    modelsManifest[key] = `${modelPathPrefix}${fileName}`;
                    break;
                }
            }
        }
        return {modelsManifest, proceduralModelsManifest};
    }

    /**
     * Packages a procedural model's metadata JSON, binary parameters, and textures into Procedural/<folder>/ in the ZIP.
     * @param {ZipArchive} zip Target ZIP archive builder.
     * @param {string} key Asset identifier.
     * @param {{generator?: string}} asset Procedural model descriptor.
     * @param {string} metaUrl Fetchable URL to the procedural asset's metadata JSON.
     * @param {AbortSignal} signal Cancels downloads if the editor closes.
     * @param {string} [prefix='Procedural/'] Target directory prefix in ZIP.
     * @returns {Promise<{generator: string, meta: string} | null>}
     */
    async addProceduralPackage(zip, key, asset, metaUrl, signal, prefix = 'Procedural/') {
        const resolvedMetaUrl = new URL(metaUrl, window.location.origin);
        const metaResponse = await fetch(resolvedMetaUrl, {signal});
        if (!metaResponse.ok) {
            return null;
        }
        const meta = await metaResponse.json();
        const folderName = (asset.generator || key).replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
        const zipPrefix = `${prefix}${folderName}`;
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
