import {DodecahedronGeometry, MeshStandardMaterial, Vector3} from 'three';
import {STONE_ASSET} from '../Data/Constants.js';

export class ScatterAssets {

    /**
     * Prepares one reusable geometry and base material per placeable scatter asset.
     */
    createScatterAssets(source) {
        const assets = new Map();
        const center = new Vector3();
        source.traverse((variant) => {
            if (!variant.isMesh) {
                return;
            }
            const {geometry} = variant;
            geometry.computeBoundingBox();
            const bounds = geometry.boundingBox;
            const height = bounds.max.y - bounds.min.y;
            bounds.getCenter(center);
            geometry.translate(-center.x, -bounds.min.y, -center.z);
            const material = variant.material.clone();
            material.emissiveMap = material.map;
            material.emissive.set(0xffffff);
            material.emissiveIntensity = .42;
            material.alphaTest = .44;
            assets.set(variant.name, {
                geometry, material, height, label: variant.name,
                scale: (variant.name.startsWith('tall_') ? .7 : .26) / height
            });
        });
        const geometry = new DodecahedronGeometry(1);
        geometry.computeBoundingBox();
        assets.set(STONE_ASSET, {
            geometry, material: new MeshStandardMaterial({roughness: 1}), height: 1,
            label: 'Streusteine', scale: .12
        });
        return assets;
    }

}
