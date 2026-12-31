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

    /** @type {WeakMap<import('three').Mesh, {splatMap: object, splatVersion: number, revision: number, snapshots: Map<number, {pixels: Uint8ClampedArray, painted: boolean}>, imageData: ImageData | null}>} */
    static historyStore = new WeakMap();

    invTerrain = new Matrix4();
    localPoint = new Vector3();
    samplePoint = new Vector3();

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
        const splatVersion = controller.splatVersion ?? 1;
        if (!store || store.splatMap !== controller.splatMap || store.splatVersion !== splatVersion) {
            const ctx = canvas.getContext('2d', {willReadFrequently: true});
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            store = {
                splatMap: controller.splatMap,
                splatVersion,
                revision: 1,
                snapshots: new Map([[1, {
                    pixels: new Uint8ClampedArray(imageData.data),
                    painted: Boolean(controller.splatPainted)
                }]]),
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
        store.snapshots.set(store.revision, {
            pixels: new Uint8ClampedArray(imageData.data),
            painted: Boolean(controller.splatPainted)
        });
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
        const entry = store?.snapshots.get(revision);
        if (!canvas || !entry || store.revision === revision) {
            return false;
        }
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        const imageData = ctx.createImageData(canvas.width, canvas.height);
        imageData.data.set(entry.pixels);
        ctx.putImageData(imageData, 0, 0);
        store.imageData = imageData;
        store.revision = revision;
        controller.splatPainted = entry.painted;
        controller.splatMap.needsUpdate = true;
        return true;
    }

    /**
     * Blends a single circular dab with Photoshop-style hardness falloff into the cached RGBA buffer
     * without flushing to the 2D canvas yet, accumulating the dirty pixel rectangle in `dirty`.
     * @param {import('three').Mesh} terrain Active PBR terrain mesh.
     * @param {Vector3} worldHit World-space brush center on the terrain.
     * @param {{layer: 'trail' | 'ground' | 'leaves' | 'erase', radius: number, hardness: number, strength: number}} options Brush settings.
     * @param {{x0: number, y0: number, x1: number, y1: number}} dirty Mutable dirty rectangle accumulator.
     * @param {boolean} [updateMatrix=true] Whether to refresh the cached inverse terrain world matrix.
     * @returns {boolean} True when at least one splat pixel was modified.
     */
    stampIntoBuffer(terrain, worldHit, {layer = 'trail', radius = 2.5, hardness = 35, strength = 65}, dirty, updateMatrix = true) {
        const controller = TerrainMaterialCatalog.getController(terrain);
        const canvas = controller?.splatMap?.image;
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

        if (updateMatrix) {
            terrain.updateWorldMatrix(true, false);
            this.invTerrain.copy(terrain.matrixWorld).invert();
        }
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
        const invSoftSpan = 1 / Math.max(1 - hardFrac, 0.001);
        const alphaBase = MathUtils.clamp(strength / 100, 0.02, 1) * 0.42;
        const invRadX = 1 / radX;
        const invRadY = 1 / radY;
        const targetR = target[0];
        const targetG = target[1];
        const targetB = target[2];
        const data = store.imageData.data;
        let touched = false;

        for (let py = y0; py <= y1; py++) {
            const dy = (py - cy) * invRadY;
            const dy2 = dy * dy;
            const rowOffset = py * res;
            for (let px = x0; px <= x1; px++) {
                const dx = (px - cx) * invRadX;
                const d2 = dx * dx + dy2;
                if (d2 >= 1) {
                    continue;
                }
                const d = Math.sqrt(d2);
                let falloff = 1;
                if (d > hardFrac) {
                    const t = (d - hardFrac) * invSoftSpan;
                    falloff = 0.5 + 0.5 * Math.cos(t * Math.PI);
                }
                const blend = falloff * alphaBase;
                if (blend <= 0.001) {
                    continue;
                }

                const offset = (rowOffset + px) * 4;
                const nr = data[offset] + (targetR - data[offset]) * blend;
                const ng = data[offset + 1] + (targetG - data[offset + 1]) * blend;
                const nb = data[offset + 2] + (targetB - data[offset + 2]) * blend;
                const sum = nr + ng + nb;
                const scale = sum > 255 ? 255 / sum : 1;
                data[offset] = Math.round(nr * scale);
                data[offset + 1] = Math.round(ng * scale);
                data[offset + 2] = Math.round(nb * scale);
                touched = true;
            }
        }

        if (touched) {
            controller.splatPainted = true;
            if (x0 < dirty.x0) {
                dirty.x0 = x0;
            }
            if (y0 < dirty.y0) {
                dirty.y0 = y0;
            }
            if (x1 > dirty.x1) {
                dirty.x1 = x1;
            }
            if (y1 > dirty.y1) {
                dirty.y1 = y1;
            }
        }
        return touched;
    }

    /**
     * Flushes an accumulated dirty pixel rectangle from the cached ImageData to the splat canvas once.
     * @param {import('three').Mesh} terrain Active PBR terrain mesh.
     * @param {{x0: number, y0: number, x1: number, y1: number}} dirty Accumulated dirty pixel bounds.
     */
    flushDirtyRect(terrain, dirty) {
        if (dirty.x0 > dirty.x1 || dirty.y0 > dirty.y1) {
            return;
        }
        const controller = TerrainMaterialCatalog.getController(terrain);
        const splatMap = controller?.splatMap;
        const canvas = splatMap?.image;
        const store = TerrainBrush.historyStore.get(terrain);
        if (!canvas || !store?.imageData) {
            return;
        }
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        ctx.putImageData(
            store.imageData,
            0,
            0,
            dirty.x0,
            dirty.y0,
            dirty.x1 - dirty.x0 + 1,
            dirty.y1 - dirty.y0 + 1
        );
        splatMap.needsUpdate = true;
    }

    /**
     * Paints a single circular dab with Photoshop-style hardness falloff onto the terrain splat map.
     * @param {import('three').Mesh} terrain Active PBR terrain mesh.
     * @param {Vector3} worldHit World-space brush center on the terrain.
     * @param {{layer: 'trail' | 'ground' | 'leaves' | 'erase', radius: number, hardness: number, strength: number}} options Brush settings.
     * @returns {boolean} True when at least one splat pixel was modified.
     */
    stamp(terrain, worldHit, options) {
        const dirty = {x0: Infinity, y0: Infinity, x1: -1, y1: -1};
        const touched = this.stampIntoBuffer(terrain, worldHit, options, dirty, true);
        if (touched) {
            this.flushDirtyRect(terrain, dirty);
        }
        return touched;
    }

    /**
     * Paints a smoothly interpolated continuous stroke between two world points with a single canvas flush.
     * @param {import('three').Mesh} terrain Active PBR terrain mesh.
     * @param {Vector3} fromWorld Previous stroke world position.
     * @param {Vector3} toWorld New stroke world position.
     * @param {{layer: 'trail' | 'ground' | 'leaves' | 'erase', radius: number, hardness: number, strength: number}} options Brush settings.
     * @returns {boolean} True when any splat pixel changed.
     */
    paintSegment(terrain, fromWorld, toWorld, options) {
        return this.paintPolyline(terrain, [fromWorld, toWorld], options);
    }

    /**
     * Paints a multi-point stroke path in memory and flushes the combined dirty region to the GPU texture once.
     * @param {import('three').Mesh} terrain Active PBR terrain mesh.
     * @param {Vector3[]} worldPoints Ordered polyline points (length >= 2).
     * @param {{layer: 'trail' | 'ground' | 'leaves' | 'erase', radius: number, hardness: number, strength: number}} options Brush settings.
     * @returns {boolean} True when any splat pixel changed.
     */
    paintPolyline(terrain, worldPoints, options) {
        if (!terrain || worldPoints.length < 2) {
            return false;
        }
        terrain.updateWorldMatrix(true, false);
        this.invTerrain.copy(terrain.matrixWorld).invert();

        const spacing = Math.max(0.12, (options.radius || 2.5) * 0.22);
        const dirty = {x0: Infinity, y0: Infinity, x1: -1, y1: -1};
        let changed = false;

        for (let seg = 1; seg < worldPoints.length; seg++) {
            const fromWorld = worldPoints[seg - 1];
            const toWorld = worldPoints[seg];
            const dist = fromWorld.distanceTo(toWorld);
            const steps = Math.max(1, Math.min(32, Math.ceil(dist / spacing)));
            for (let i = 1; i <= steps; i++) {
                this.samplePoint.lerpVectors(fromWorld, toWorld, i / steps);
                if (this.stampIntoBuffer(terrain, this.samplePoint, options, dirty, false)) {
                    changed = true;
                }
            }
        }

        if (changed) {
            this.flushDirtyRect(terrain, dirty);
        }
        return changed;
    }

}
