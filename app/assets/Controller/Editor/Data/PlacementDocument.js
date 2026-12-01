import {
    DOCUMENT_VERSION,
    GRASS_GROUP,
    IMAGE_DATA,
    MATERIAL_FLAGS,
    MATERIAL_NUMBERS,
    PLACEMENT_FORMAT,
    SCENE_ID,
    TEXTURE_SLOTS
} from './Constants.js';

export class PlacementDocument {

    /**
     * Creates a versioned document using plain, serializable scene data.
     */
    makePlacementDocument(instances, materials = [], textures = [], groups = []) {
        return {
            format: PLACEMENT_FORMAT,
            version: DOCUMENT_VERSION,
            scene: SCENE_ID,
            instances,
            materials,
            textures,
            groups
        };
    }

    /**
     * Validates references and values before replacing the current scatter world.
     */
    validatePlacementDocument(document, assets) {
        const validScene = typeof document?.scene === 'string' && document.scene.trim().length > 0;
        if (document?.format !== PLACEMENT_FORMAT || document.version !== DOCUMENT_VERSION || !validScene) {
            throw new Error('Die Datei enthält kein unterstütztes Platzierungsformat.');
        }
        const textures = this.indexEntries(document.textures, (texture) => (
            texture.id !== 'base' && this.label(texture.name) && this.imageData(texture.data)
        ));
        const materials = this.indexEntries(document.materials, (material) => (
            assets.has(material.asset) && this.label(material.name)
            && this.hexColor(material.color) && this.hexColor(material.emissive)
            && Object.entries(MATERIAL_NUMBERS).every(([key, [min, max]]) => (
                this.scalar(material[key]) && material[key] >= min && material[key] <= max
            ))
            && MATERIAL_FLAGS.every((key) => typeof material[key] === 'boolean')
            && TEXTURE_SLOTS.every((slot) => this.validTexture(material[slot], assets.get(material.asset).material[slot], textures))
        ));
        this.indexEntries(document.instances, (instance) => (
            assets.has(instance.asset)
            && (instance.material === null || materials.get(instance.material)?.asset === instance.asset)
            && this.vector(instance.position, 3) && this.vector(instance.rotation, 3)
            && this.vector(instance.scale, 3) && instance.scale.every((value) => value > 0 && Math.fround(value) > 0)
            && this.vector(instance.color, 3) && instance.color.every((value) => value >= 0)
            && (instance.visible === undefined || typeof instance.visible === 'boolean')
        ));
        this.indexEntries(document.groups ?? [], (group) => (
            (group.id === GRASS_GROUP || assets.has(group.id)) && typeof group.name === 'string'
            && (group.material === null || (assets.has(group.id) && materials.get(group.material)?.asset === group.id))
            && this.vector(group.position, 3) && this.vector(group.rotation, 3) && this.vector(group.scale, 3)
            && this.scalar(group.renderOrder)
            && ['visible', 'castShadow', 'receiveShadow'].every((key) => typeof group[key] === 'boolean')
        ));
    }

    /**
     * Checks an array of identifiable records and indexes it for reference validation.
     */
    indexEntries(entries, valid) {
        if (!Array.isArray(entries)) {
            throw new Error('Die Platzierungsdatei ist unvollständig.');
        }
        const result = new Map();
        for (const entry of entries) {
            if (!this.label(entry?.id) || result.has(entry.id) || !valid(entry)) {
                throw new Error('Die Platzierungsdatei enthält ungültige oder doppelte Einträge.');
            }
            result.set(entry.id, entry);
        }
        return result;
    }

    /**
     * Checks a texture reference and its UV transform.
     */
    validTexture(texture, base, textures) {
        return texture && (
            texture.source === null || (texture.source === 'base' && base)
            || (texture.source !== 'base' && textures.has(texture.source))
        ) && this.vector(texture.repeat, 2) && this.vector(texture.offset, 2)
            && this.vector(texture.center, 2) && this.scalar(texture.rotation);
    }

    /**
     * Checks whether an ID or display label is valid.
     */
    label(value) {
        return typeof value === 'string' && value.trim().length > 0;
    }

    /**
     * Checks whether the value is an sRGB hex color.
     */
    hexColor(value) {
        return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
    }

    /**
     * Checks whether the value fits a GPU float.
     */
    scalar(value) {
        return Number.isFinite(value) && Number.isFinite(Math.fround(value));
    }

    /**
     * Checks whether all vector components are valid scalars.
     */
    vector(value, size) {
        return Array.isArray(value) && value.length === size && value.every((item) => this.scalar(item));
    }

    /**
     * Checks whether the value contains an embedded raster image data URL.
     */
    imageData(value) {
        return typeof value === 'string' && IMAGE_DATA.test(value);
    }

}
