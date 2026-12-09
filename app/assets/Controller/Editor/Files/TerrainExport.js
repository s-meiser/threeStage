import {Mesh, MeshStandardMaterial, TextureSource} from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';

export class TerrainExport {

    /**
     * Exports a snapshot of the current terrain in world coordinates as a standalone GLB.
     */
    async exportTerrain(terrain) {
        terrain.updateWorldMatrix(true, false);
        const material = this.createExportMaterial(terrain.material);
        const mesh = new Mesh(terrain.geometry.clone(), material);
        mesh.name = terrain.name || 'Gelände';
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(terrain.matrixWorld);

        const textures = [];
        for (const [key, texture] of Object.entries(material)) {
            if (texture?.isTexture) {
                const copy = texture.clone();
                copy.source = new TextureSource(texture.image);
                material[key] = copy;
                textures.push(copy);
            }
        }

        try {
            const data = await new GLTFExporter().parseAsync(mesh, {binary: true});
            return new Blob([data], {type: 'model/gltf-binary'});
        } finally {
            mesh.geometry.dispose();
            material.dispose();
            for (const texture of textures) {
                texture.dispose();
            }
        }
    }

    /**
     * Produces a standard PBR material clone suitable for glTF 2.0 serialization, including NodeMaterials.
     * @param {import('three').Material} source Source terrain material.
     * @returns {import('three').Material}
     */
    createExportMaterial(source) {
        if (!source?.isNodeMaterial) {
            return source.clone();
        }
        const exported = new MeshStandardMaterial();
        exported.copy(source);
        return exported;
    }

}
