import {ProjectDocument} from '../Data/ProjectDocument.js';
import {TerrainExport} from './TerrainExport.js';
import {ZipArchive} from './ZipArchive.js';

export class TemplateExporter {

    constructor() {
        this.projectDocument = new ProjectDocument();
        this.terrainExport = new TerrainExport();
    }

    /**
     * Packages the active scene, modular JSON files, and GLB models into a ready-to-use template ZIP archive.
     */
    async exportZip({scene, target, projectionOverrides, groups, objects, terrainOperations, signal}) {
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

        const modelsManifest = {};
        const modelUrls = this.resolveExportModelUrls(scene);
        for (const [key, url] of Object.entries(modelUrls)) {
            signal.throwIfAborted();
            const fileName = new URL(url, window.location.origin).pathname.split('/').pop() || `${key}.glb`;
            const response = await fetch(url, {signal});
            if (response.ok) {
                await zip.addBinary(`Models/${fileName}`, await response.arrayBuffer());
                modelsManifest[key] = `Models/${fileName}`;
            }
        }

        if (scene.terrain) {
            signal.throwIfAborted();
            const terrainBlob = await this.terrainExport.exportTerrain(scene.terrain);
            signal.throwIfAborted();
            await zip.addBinary('Models/terrain.glb', terrainBlob);
        }

        zip.addJson('template.json', {
            id: scene.templateId ?? 'custom-template',
            name: scene.templateName ?? 'Exportierte Vorlage',
            description: 'Aus dem 3D-Editor exportierte Vorlage',
            terrainType: scene.terrainType ?? 'flat',
            scenes: scenesManifest,
            models: modelsManifest
        });

        return zip.toBlob();
    }

    /**
     * Collects fetchable URLs only for model assets actually referenced in the exported scene.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} scene Active scene instance.
     * @returns {Record<string, string>}
     */
    resolveExportModelUrls(scene) {
        if (typeof scene.getUsedModelUrls === 'function') {
            return scene.getUsedModelUrls();
        }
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
