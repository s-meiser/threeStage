import {SRGBColorSpace} from 'three';
import {MATERIAL_FLAGS, MATERIAL_NUMBERS, TEXTURE_SLOTS} from '../Data/Constants.js';

export class ScatterMaterial {

    /**
     * Captures the editable parts of the material supplied by an asset.
     */
    describeMaterial(material) {
        const settings = {
            name: 'Standard',
            color: `#${material.color.getHexString()}`,
            emissive: `#${material.emissive.getHexString()}`
        };
        for (const key of [...Object.keys(MATERIAL_NUMBERS), ...MATERIAL_FLAGS]) {
            settings[key] = material[key];
        }
        for (const slot of TEXTURE_SLOTS) {
            const texture = material[slot];
            settings[slot] = {
                source: texture ? 'base' : null,
                repeat: texture?.repeat.toArray() ?? [1, 1],
                offset: texture?.offset.toArray() ?? [0, 0],
                center: texture?.center.toArray() ?? [0, 0],
                rotation: texture?.rotation ?? 0
            };
        }
        return settings;
    }

    /**
     * Builds one material for a batch. UV transforms belong to this batch's texture copies.
     */
    createScatterMaterial(base, settings, images) {
        const material = base.clone();
        material.name = settings.name;
        material.color.set(settings.color);
        material.emissive.set(settings.emissive);
        for (const key of [...Object.keys(MATERIAL_NUMBERS), ...MATERIAL_FLAGS]) {
            material[key] = settings[key];
        }
        for (const slot of TEXTURE_SLOTS) {
            const {source, repeat, offset, center, rotation} = settings[slot];
            const original = source === 'base' ? base[slot] : images.get(source)?.texture;
            const texture = original?.clone() ?? null;
            if (texture) {
                texture.colorSpace = SRGBColorSpace;
                texture.flipY = base[slot]?.flipY ?? base.map?.flipY ?? true;
                texture.repeat.fromArray(repeat);
                texture.offset.fromArray(offset);
                texture.center.fromArray(center);
                texture.rotation = rotation;
                texture.needsUpdate = true;
            }
            material[slot] = texture;
        }
        return material;
    }

    /**
     * Releases a variant and the texture wrappers owned by it.
     */
    disposeScatterMaterial(material) {
        for (const slot of TEXTURE_SLOTS) {
            material[slot]?.dispose();
        }
        material.dispose();
    }

}
