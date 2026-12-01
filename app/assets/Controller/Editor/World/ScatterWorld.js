import {Color, Group, InstancedMesh, MathUtils, Object3D, TextureLoader} from 'three';
import {GRASS_GROUP, STONE_ASSET} from '../Data/Constants.js';
import {PlacementDocument} from '../Data/PlacementDocument.js';
import {ScatterAssets} from './ScatterAssets.js';
import {ScatterMaterial} from './ScatterMaterial.js';

export class ScatterWorld {

    constructor(landscape, grassSource) {
        this.placementDocument = new PlacementDocument();
        this.scatterAssets = new ScatterAssets();
        this.scatterMaterial = new ScatterMaterial();

        this.placements = new Map();
        this.materials = new Map();
        this.images = new Map();
        this.slots = new Map();
        this.transform = new Object3D();
        this.tint = new Color();
        this.disposed = false;

        this.assets = this.scatterAssets.createScatterAssets(grassSource);
        this.grass = new Group();
        this.grass.name = 'Gras';
        landscape.add(this.grass);
        for (const [id, asset] of this.assets) {
            const group = new Group();
            group.name = asset.label;
            group.userData.placementAsset = id;
            group.receiveShadow = true;
            asset.group = group;
            asset.defaultMaterial = this.scatterMaterial.describeMaterial(asset.material);
            asset.materialId = null;
            asset.ids = new Set();
            (id === STONE_ASSET ? landscape : this.grass).add(group);
        }
    }

    /**
     * Loads the initial or imported placements, decoding images before changing the scene.
     */
    async replace(data, isCurrent = () => true, applyScene) {
        this.placementDocument.validatePlacementDocument(data, this.assets);
        const decoded = await Promise.allSettled(data.textures.map(async (image) => ({
            ...image, texture: await new TextureLoader().loadAsync(image.data)
        })));
        const images = new Map(decoded.filter(({status}) => status === 'fulfilled').map(({value}) => [value.id, value]));
        if (this.disposed || !isCurrent() || images.size !== data.textures.length) {
            this.disposeImages(images);
            if (!this.disposed && isCurrent()) {
                throw new Error('Eine eingebettete Textur konnte nicht geladen werden.');
            }
            return false;
        }

        try {
            applyScene?.();
        } catch (error) {
            this.disposeImages(images);
            throw error;
        }

        for (const asset of this.assets.values()) {
            this.clearBatches(asset);
            asset.ids.clear();
        }
        this.disposeImages(this.images);
        this.images = images;
        this.materials = new Map(data.materials.map((material) => [material.id, material]));
        this.restoreGroups(data.groups ?? []);
        this.placements.clear();
        for (const placement of data.instances) {
            this.placements.set(placement.id, placement);
            this.assets.get(placement.asset).ids.add(placement.id);
        }
        for (const key of this.assets.keys()) {
            this.rebuild(key);
        }
        return true;
    }

    /**
     * Returns versioned placement data independent of Three.js objects.
     */
    toDocument() {
        const textures = [...this.images.values()].map(({id, name, data}) => ({id, name, data}));
        const groups = [[GRASS_GROUP, this.grass], ...[...this.assets].map(([id, {group}]) => [id, group])]
            .map(([id, group]) => ({
                id, name: group.name, material: this.assets.get(id)?.materialId ?? null,
                position: group.position.toArray(), rotation: [group.rotation.x, group.rotation.y, group.rotation.z],
                scale: group.scale.toArray(), renderOrder: group.renderOrder,
                visible: group.visible, castShadow: group.castShadow, receiveShadow: group.receiveShadow
            }));
        return this.placementDocument.makePlacementDocument(
            [...this.placements.values()],
            [...this.materials.values()],
            textures,
            groups
        );
    }

    /**
     * Restores the placement groups and their material defaults.
     */
    restoreGroups(groups) {
        const saved = new Map(groups.map((group) => [group.id, group]));
        const restore = (group, state, name, receiveShadow) => {
            group.name = state?.name ?? name;
            group.position.fromArray(state?.position ?? [0, 0, 0]);
            group.rotation.fromArray(state?.rotation ?? [0, 0, 0]);
            group.scale.fromArray(state?.scale ?? [1, 1, 1]);
            group.renderOrder = state?.renderOrder ?? 0;
            group.visible = state?.visible ?? true;
            group.castShadow = state?.castShadow ?? false;
            group.receiveShadow = state?.receiveShadow ?? receiveShadow;
        };
        restore(this.grass, saved.get(GRASS_GROUP), 'Gras', false);
        for (const [id, asset] of this.assets) {
            const state = saved.get(id);
            restore(asset.group, state, asset.label, true);
            asset.materialId = state?.material ?? null;
        }
    }

    /**
     * Adds a placement at a point expressed in the asset group's local coordinates.
     */
    add(key, point) {
        const asset = this.assets.get(key);
        const id = MathUtils.generateUUID();
        const {scale} = asset;
        const position = point.toArray();
        position[1] -= asset.geometry.boundingBox.min.y * scale;
        this.placements.set(id, {
            id, asset: key, material: null, position,
            rotation: [0, 0, 0], scale: [scale, scale, scale], color: [1, 1, 1]
        });
        asset.ids.add(id);
        this.rebuild(key);
        return id;
    }

    /**
     * Removes a placement from the document and its rendering batch.
     */
    remove(id) {
        const {asset} = this.placements.get(id);
        this.placements.delete(id);
        this.assets.get(asset).ids.delete(id);
        this.rebuild(asset);
    }

    /**
     * Toggles an individual placement while retaining its ID, transform, and material.
     */
    toggleVisibility(id) {
        const placement = this.placements.get(id);
        const visible = placement.visible === false;
        if (visible) {
            delete placement.visible;
        } else {
            placement.visible = false;
        }
        this.rebuild(placement.asset);
        return visible;
    }

    /**
     * Updates a placement's transform or tint in the rendering batch.
     */
    update(placement, tintOnly = false) {
        const slot = this.slots.get(placement.id);
        if (!slot) {
            return;
        }
        const {mesh, index} = slot;
        if (tintOnly) {
            mesh.setColorAt(index, this.tint.fromArray(placement.color));
            mesh.instanceColor.addUpdateRange(index * 3, 3);
            mesh.instanceColor.needsUpdate = true;
            return;
        }
        this.writeTransform(mesh, index, placement);
        mesh.instanceMatrix.addUpdateRange(index * 16, 16);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
    }

    /**
     * Returns editable material settings for a placement.
     */
    materialFor(placement, group = false) {
        const asset = this.assets.get(placement.asset);
        const id = group ? asset.materialId : placement.material ?? asset.materialId;
        return this.materials.get(id) ?? asset.defaultMaterial;
    }

    /**
     * Assigns an existing variant or the asset default.
     */
    assignMaterial(placement, material, group = false) {
        if (group) {
            this.assets.get(placement.asset).materialId = material;
        } else {
            placement.material = material;
        }
        this.rebuild(placement.asset);
    }

    /**
     * Edits a placement's material, copying the variant if another placement uses it.
     */
    editMaterial(placement, edit, group = false) {
        const settings = structuredClone(this.materialFor(placement, group));
        const asset = this.assets.get(placement.asset);
        const material = group ? asset.materialId : placement.material;
        const shared = material === null || (!group && material === asset.materialId) || [...asset.ids].some((id) => (
            (group || id !== placement.id) && this.placements.get(id).material === material
        ));
        if (shared) {
            settings.id = MathUtils.generateUUID();
            const suffix = group ? 'Gruppe' : [...asset.ids].indexOf(placement.id) + 1;
            settings.name = `${asset.label} · ${suffix}`;
        }
        settings.asset = placement.asset;
        edit(settings);
        this.materials.set(settings.id, settings);
        this.assignMaterial(placement, settings.id, group);
    }

    /**
     * Adds a portable image to the material palette.
     */
    async addImage(name, data) {
        if (!this.placementDocument.imageData(data)) {
            throw new Error('Wähle ein Bild im Format PNG, JPEG, WebP, AVIF oder GIF.');
        }
        const images = this.images;
        const texture = await new TextureLoader().loadAsync(data).catch(() => {
            throw new Error('Das Bild konnte nicht geöffnet werden.');
        });
        if (this.disposed || this.images !== images) {
            texture.dispose();
            return false;
        }
        const id = MathUtils.generateUUID();
        images.set(id, {id, name, data, texture});
        return true;
    }

    /**
     * Rebuilds the affected asset's batches while keeping its group stable.
     */
    rebuild(key) {
        const asset = this.assets.get(key);
        this.clearBatches(asset);
        const batches = new Map();
        for (const id of asset.ids) {
            const placement = this.placements.get(id);
            if (placement.visible === false) {
                continue;
            }
            const materialId = placement.material ?? asset.materialId;
            if (!batches.has(materialId)) {
                batches.set(materialId, []);
            }
            batches.get(materialId).push(placement);
        }
        for (const [materialId, placements] of batches) {
            const settings = this.materials.get(materialId);
            const material = settings
                ? this.scatterMaterial.createScatterMaterial(asset.material, settings, this.images)
                : asset.material;
            const mesh = new InstancedMesh(asset.geometry, material, placements.length);
            mesh.receiveShadow = asset.group.receiveShadow;
            mesh.castShadow = asset.group.castShadow;
            mesh.userData.placementIds = placements.map((placement, index) => {
                this.writeTransform(mesh, index, placement);
                mesh.setColorAt(index, this.tint.fromArray(placement.color));
                this.slots.set(placement.id, {mesh, index});
                return placement.id;
            });
            asset.group.add(mesh);
        }
    }

    /**
     * Copies the layer's shadow settings to its existing rendering batches.
     */
    updateShadows(key) {
        const {group} = this.assets.get(key);
        for (const mesh of group.children) {
            mesh.castShadow = group.castShadow;
            mesh.receiveShadow = group.receiveShadow;
        }
    }

    /**
     * Writes a local transform at a batch index.
     */
    writeTransform(mesh, index, {position, rotation, scale}) {
        const transform = this.transform;
        transform.position.fromArray(position);
        transform.rotation.fromArray(rotation);
        transform.scale.fromArray(scale);
        transform.updateMatrix();
        mesh.setMatrixAt(index, transform.matrix);
    }

    /**
     * Drops all batches of an asset and releases their owned resources.
     */
    clearBatches(asset) {
        for (const mesh of asset.group.children) {
            for (const id of mesh.userData.placementIds) {
                this.slots.delete(id);
            }
            mesh.dispose();
            if (mesh.material !== asset.material) {
                this.scatterMaterial.disposeScatterMaterial(mesh.material);
            }
        }
        asset.group.clear();
    }

    /**
     * Releases all textures in a palette.
     */
    disposeImages(images) {
        for (const {texture} of images.values()) {
            texture.dispose();
        }
        images.clear();
    }

    /**
     * Releases placement buffers, custom materials, and locally owned assets.
     */
    dispose() {
        this.disposed = true;
        for (const asset of this.assets.values()) {
            this.clearBatches(asset);
            asset.material.dispose();
        }
        this.assets.get(STONE_ASSET).geometry.dispose();
        this.disposeImages(this.images);
    }

}
