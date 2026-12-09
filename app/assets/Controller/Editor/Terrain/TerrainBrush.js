import {MathUtils, Matrix4, Vector3} from 'three';
import {TerrainMaterialCatalog} from './TerrainMaterialCatalog.js';

const CHANNEL_TARGETS = {
    trail: [255, 0, 0],
    ground: [0, 255, 0],
    leaves: [0, 0, 255],
    erase: [0, 0, 0]
};

/**
 * Interactive 3D terrain splat-map painter operating directly on a PBR terrain's 512x512 RGBA splat texture.
 * Supports Photoshop-style hardness falloff, continuous interpolated strokes, and revision-based undo/redo.
 */
export class TerrainBrush {
    static MAX_SNAPSHOTS = 45;

    /** @type {WeakMap<import('three').Mesh, {revision: number, snapshots: Map<number, Uint8ClampedArray>, imageData: ImageData | null}>} */
    static historyStore = new WeakMap();

    invTerrain = new Matrix4();
    localPoint = new Vector3();

    /**
     * Ensures the history store exists for a terrain mesh and captures its initial baseline splat pixels.
     * @param {import('three').Mesh} terrain Active terrain mesh.
     * @returns {{revision: number, snapshots: Map<number, Uint8ClampedArray>, imageData: ImageData | null} | null}
     */
    ensureStore(terrain) {
        const controller = TerrainMaterialCatalog.getController(terrain);
        const canvas = controller?.splatMap?.image;
        if (!canvas || typeof canvas.getContext !== 'function') {
            return null;
        }
        let store = TerrainBrush.historyStore.get(terrain);
        if (!store || store.splatMap !== controller.splatMap) {
            const ctx = canvas.getContext('2d', {willReadFrequently: true});
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            store = {
                splatMap: controller.splatMap,
                revision: 1,
                snapshots: new Map([[1, new Uint8ClampedArray(imageData.data)]]),
                imageData
            };
            TerrainBrush.historyStore.set(terrain, store);
        }
        return store;
    }

    /**
     * Refreshes the cached ImageData after external splat regeneration (e.g. inspector sliders or resize).
     * @param {import('three').Mesh} terrain Active terrain mesh.
     * @returns {number | null} New revision ID.
     */
    captureRevision(terrain) {
        const controller = TerrainMaterialCatalog.getController(terrain);
        const canvas = controller?.splatMap?.image;
        if (!canvas || typeof canvas.getContext !== 'function') {
            return null;
        }
        const store = this.ensureStore(terrain);
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        store.imageData = imageData;
        store.revision += 1;
        store.snapshots.set(store.revision, new Uint8ClampedArray(imageData.data));
        while (store.snapshots.size > TerrainBrush.MAX_SNAPSHOTS) {
            const oldestKey = store.snapshots.keys().next().value;
            store.snapshots.delete(oldestKey);
        }
        return store.revision;
    }

    /**
     * Returns the current splat revision ID for lightweight history serialization.
     * @param {import('three').Mesh | null} terrain Active terrain mesh.
     * @returns {number | null}
     */
    getRevision(terrain) {
        if (!terrain) {
            return null;
        }
        const store = this.ensureStore(terrain);
        return store ? store.revision : null;
    }

    /**
     * Restores a previously captured splat revision during undo/redo.
     * @param {import('three').Mesh | null} terrain Active terrain mesh.
     * @param {number | null | undefined} revision Target revision ID.
     * @returns {boolean} True when pixels were restored.
     */
    restoreRevision(terrain, revision) {
        if (!terrain || typeof revision !== 'number') {
            return false;
        }
        const controller = TerrainMaterialCatalog.getController(terrain);
        const canvas = controller?.splatMap?.image;
        const store = TerrainBrush.historyStore.get(terrain);
        const pixels = store?.snapshots.get(revision);
        if (!canvas || !pixels || store.revision === revision) {
            return false;
        }
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        const imageData = ctx.createImageData(canvas.width, canvas.height);
        imageData.data.set(pixels);
        ctx.putImageData(imageData, 0, 0);
        store.imageData = imageData;
        store.revision = revision;
        controller.splatMap.needsUpdate = true;
        return true;
    }

    /**
     * Paints a single circular dab with Photoshop-style hardness falloff onto the terrain splat map.
     * @param {import('three').Mesh} terrain Active PBR terrain mesh.
     * @param {Vector3} worldHit World-space brush center on the terrain.
     * @param {{layer: 'trail' | 'ground' | 'leaves', radius: number, hardness: number, strength: number}} options Brush settings.
     * @returns {boolean} True when at least one splat pixel was modified.
     */
    stamp(terrain, worldHit, {layer = 'trail', radius = 2.5, hardness = 35, strength = 65}) {
        const controller = TerrainMaterialCatalog.getController(terrain);
        const splatMap = controller?.splatMap;
        const canvas = splatMap?.image;
        if (!canvas || !terrain?.geometry?.boundingBox) {
            return false;
        }

        const target = CHANNEL_TARGETS[layer] ?? CHANNEL_TARGETS.trail;
        const store = this.ensureStore(terrain);
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        const res = canvas.width;
        if (!store.imageData || store.imageData.width !== res) {
            store.imageData = ctx.getImageData(0, 0, res, res);
        }

        terrain.updateWorldMatrix(true, false);
        this.invTerrain.copy(terrain.matrixWorld).invert();
        this.localPoint.copy(worldHit).applyMatrix4(this.invTerrain);

        const {min, max} = terrain.geometry.boundingBox;
        const spanX = Math.max(max.x - min.x, 1e-4);
        const spanZ = Math.max(max.z - min.z, 1e-4);

        const u = (this.localPoint.x - min.x) / spanX;
        const v = (this.localPoint.z - min.z) / spanZ;
        if (u < -0.1 || u > 1.1 || v < -0.1 || v > 1.1) {
            return false;
        }

        const cx = u * (res - 1);
        const cy = v * (res - 1);
        const radX = Math.max(1, (radius / spanX) * (res - 1));
        const radY = Math.max(1, (radius / spanZ) * (res - 1));

        const x0 = Math.max(0, Math.floor(cx - radX));
        const x1 = Math.min(res - 1, Math.ceil(cx + radX));
        const y0 = Math.max(0, Math.floor(cy - radY));
        const y1 = Math.min(res - 1, Math.ceil(cy + radY));
        if (x0 > x1 || y0 > y1) {
            return false;
        }

        const hardFrac = MathUtils.clamp(hardness / 100, 0, 0.98);
        const alphaBase = MathUtils.clamp(strength / 100, 0.02, 1) * 0.42;
        const data = store.imageData.data;
        let touched = false;

        for (let py = y0; py <= y1; py++) {
            const dy = (py - cy) / radY;
            const dy2 = dy * dy;
            for (let px = x0; px <= x1; px++) {
                const dx = (px - cx) / radX;
                const d2 = dx * dx + dy2;
                if (d2 >= 1) {
                    continue;
                }
                const d = Math.sqrt(d2);
                let falloff = 1;
                if (d > hardFrac) {
                    const t = (d - hardFrac) / Math.max(1 - hardFrac, 0.001);
                    falloff = 0.5 + 0.5 * Math.cos(t * Math.PI);
                }
                const blend = falloff * alphaBase;
                if (blend <= 0.001) {
                    continue;
                }

                const offset = (py * res + px) * 4;
                const nr = data[offset] + (target[0] - data[offset]) * blend;
                const ng = data[offset + 1] + (target[1] - data[offset + 1]) * blend;
                const nb = data[offset + 2] + (target[2] - data[offset + 2]) * blend;
                const sum = nr + ng + nb;
                const scale = sum > 255 ? 255 / sum : 1;
                data[offset] = Math.round(nr * scale);
                data[offset + 1] = Math.round(ng * scale);
                data[offset + 2] = Math.round(nb * scale);
                touched = true;
            }
        }

        if (touched) {
            ctx.putImageData(store.imageData, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
            splatMap.needsUpdate = true;
        }
        return touched;
    }

    /**
     * Paints a smoothly interpolated continuous stroke between two world points.
     * @param {import('three').Mesh} terrain Active PBR terrain mesh.
     * @param {Vector3} fromWorld Previous stroke world position.
     * @param {Vector3} toWorld New stroke world position.
     * @param {{layer: 'trail' | 'ground' | 'leaves', radius: number, hardness: number, strength: number}} options Brush settings.
     * @returns {boolean} True when any splat pixel changed.
     */
    paintSegment(terrain, fromWorld, toWorld, options) {
        const dist = fromWorld.distanceTo(toWorld);
        const spacing = Math.max(0.12, (options.radius || 2.5) * 0.22);
        const steps = Math.max(1, Math.min(32, Math.ceil(dist / spacing)));
        const sample = new Vector3();
        let changed = false;
        for (let i = 1; i <= steps; i++) {
            sample.lerpVectors(fromWorld, toWorld, i / steps);
            if (this.stamp(terrain, sample, options)) {
                changed = true;
            }
        }
        return changed;
    }

}
