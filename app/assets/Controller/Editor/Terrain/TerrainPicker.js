import {Box3, MathUtils, Matrix4, Plane, Ray, Raycaster, Vector2, Vector3} from 'three';
import {Visibility} from '../Viewport/Visibility.js';

const HOVER_EXACT_TRIANGLE_LIMIT = 6000;

/**
 * Performs fast heightfield DDA terrain raycasting, O(1) bilinear height sampling,
 * and bounding-box-accelerated object/marker picking for the Modeling viewport.
 */
export class TerrainPicker {
    ray = new Raycaster();
    verticalRay = new Raycaster();
    pointer = new Vector2();
    downDirection = new Vector3(0, -1, 0);
    probeOrigin = new Vector3();
    hoverBox = new Box3();
    meshBox = new Box3();
    hoverPoint = new Vector3();
    invTerrain = new Matrix4();
    localRay = new Ray();
    triA = new Vector3();
    triB = new Vector3();
    triC = new Vector3();
    triHit = new Vector3();
    bestHit = new Vector3();
    groundPlane = new Plane(new Vector3(0, 1, 0), 0);
    planeHit = new Vector3();
    visibility = new Visibility();

    /**
     * @param {object} options Scene and canvas references.
     * @param {HTMLCanvasElement} options.canvas Active renderer canvas.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} options.trail Active editor scene.
     * @param {import('../World/MarkerWorld.js').MarkerWorld | null} options.markers Rendered marker objects.
     */
    constructor({canvas, trail, markers}) {
        this.canvas = canvas;
        this.trail = trail;
        this.markers = markers;
    }

    /**
     * Updates the internal raycaster from client coordinates.
     * @param {number} clientX Pointer X in viewport pixels.
     * @param {number} clientY Pointer Y in viewport pixels.
     * @param {boolean} [updateSceneMatrices=true] Whether to refresh the full scene graph world matrices.
     */
    updateRayFromClient(clientX, clientY, updateSceneMatrices = true) {
        const {left, top, width, height} = this.canvas.getBoundingClientRect();
        this.pointer.set((clientX - left) / width * 2 - 1, 1 - (clientY - top) / height * 2);
        if (updateSceneMatrices) {
            this.trail.scene.updateMatrixWorld(true);
        }
        this.trail.camera.object.updateMatrixWorld();
        this.ray.setFromCamera(this.pointer, this.trail.camera.object);
    }

    /**
     * Intersects the current ray directly with the visible terrain mesh using fast heightfield
     * analytical/DDA traversal instead of brute-force 96k-triangle CPU raycasting.
     * @returns {{point: Vector3, distance: number, object: import('three').Mesh} | null}
     */
    intersectTerrain() {
        const {terrain} = this.trail;
        if (!terrain) {
            if (this.ray.ray.intersectPlane(this.groundPlane, this.planeHit)) {
                const distance = this.ray.ray.origin.distanceTo(this.planeHit);
                if (distance <= 600) {
                    return {point: this.planeHit.clone(), distance, object: null};
                }
            }
            return null;
        }
        if (!this.visibility.isVisible(terrain)) {
            return null;
        }
        const geometry = terrain.geometry;
        const pos = geometry?.attributes?.position;
        if (!pos) {
            return null;
        }
        if (!geometry.boundingBox) {
            geometry.computeBoundingBox();
        }
        const box = geometry.boundingBox;
        const params = geometry.parameters ?? {};
        const cols = (params.widthSegments ?? Math.round(Math.sqrt(pos.count)) - 1) + 1;
        const rows = (params.heightSegments ?? Math.round(pos.count / cols) - 1) + 1;
        if (cols < 2 || rows < 2 || cols * rows !== pos.count) {
            return this.ray.intersectObject(terrain, false)[0] ?? null;
        }

        terrain.updateWorldMatrix(true, false);
        this.invTerrain.copy(terrain.matrixWorld).invert();
        this.localRay.copy(this.ray.ray).applyMatrix4(this.invTerrain);

        const {origin, direction} = this.localRay;
        const ox = origin.x;
        const oy = origin.y;
        const oz = origin.z;
        const dx = direction.x;
        const dy = direction.y;
        const dz = direction.z;

        // Slab test against terrain bounding box.
        let tMin = 0;
        let tMax = Infinity;
        for (const axis of ['x', 'y', 'z']) {
            const o = origin[axis];
            const d = direction[axis];
            const bMin = box.min[axis];
            const bMax = box.max[axis];
            if (Math.abs(d) < 1e-8) {
                if (o < bMin - 1e-4 || o > bMax + 1e-4) {
                    return null;
                }
            } else {
                let t1 = (bMin - o) / d;
                let t2 = (bMax - o) / d;
                if (t1 > t2) {
                    const tmp = t1;
                    t1 = t2;
                    t2 = tmp;
                }
                if (t1 > tMin) {
                    tMin = t1;
                }
                if (t2 < tMax) {
                    tMax = t2;
                }
                if (tMin > tMax) {
                    return null;
                }
            }
        }

        // O(1) analytical plane fast-path for flat terrains.
        if (box.max.y - box.min.y < 1e-4) {
            if (Math.abs(dy) < 1e-8) {
                return null;
            }
            const t = (box.min.y - oy) / dy;
            if (t < 0) {
                return null;
            }
            const hx = ox + dx * t;
            const hz = oz + dz * t;
            if (hx < box.min.x - 1e-4 || hx > box.max.x + 1e-4 || hz < box.min.z - 1e-4 || hz > box.max.z + 1e-4) {
                return null;
            }
            const point = new Vector3(hx, box.min.y, hz).applyMatrix4(terrain.matrixWorld);
            return {point, distance: this.ray.ray.origin.distanceTo(point), object: terrain};
        }

        // Exact 2D grid DDA traversal across sculpted heightfield cells in front-to-back order.
        const spanX = Math.max(box.max.x - box.min.x, 1e-4);
        const spanZ = Math.max(box.max.z - box.min.z, 1e-4);
        const cellW = spanX / (cols - 1);
        const cellD = spanZ / (rows - 1);

        const sx = ox + dx * tMin;
        const sz = oz + dz * tMin;
        let c = MathUtils.clamp(Math.floor((sx - box.min.x) / cellW), 0, cols - 2);
        let r = MathUtils.clamp(Math.floor((sz - box.min.z) / cellD), 0, rows - 2);

        const stepX = dx > 1e-8 ? 1 : (dx < -1e-8 ? -1 : 0);
        const stepZ = dz > 1e-8 ? 1 : (dz < -1e-8 ? -1 : 0);
        const tDeltaX = stepX !== 0 ? Math.abs(cellW / dx) : Infinity;
        const tDeltaZ = stepZ !== 0 ? Math.abs(cellD / dz) : Infinity;
        let tMaxX = stepX > 0
            ? (box.min.x + (c + 1) * cellW - ox) / dx
            : (stepX < 0 ? (box.min.x + c * cellW - ox) / dx : Infinity);
        let tMaxZ = stepZ > 0
            ? (box.min.z + (r + 1) * cellD - oz) / dz
            : (stepZ < 0 ? (box.min.z + r * cellD - oz) / dz : Infinity);

        let tCur = tMin;
        const maxSteps = cols + rows + 4;
        for (let step = 0; step < maxSteps; step++) {
            const tNext = Math.min(tMaxX, tMaxZ, tMax);
            const yA = oy + dy * tCur;
            const yB = oy + dy * tNext;
            const rayMinY = yA < yB ? yA : yB;
            const rayMaxY = yA > yB ? yA : yB;

            const i00 = r * cols + c;
            const i10 = i00 + 1;
            const i01 = i00 + cols;
            const i11 = i01 + 1;

            const y00 = pos.getY(i00);
            const y10 = pos.getY(i10);
            const y01 = pos.getY(i01);
            const y11 = pos.getY(i11);
            const cellMinY = Math.min(y00, y10, y01, y11);
            const cellMaxY = Math.max(y00, y10, y01, y11);

            if (rayMaxY >= cellMinY - 1e-4 && rayMinY <= cellMaxY + 1e-4) {
                let bestDistSq = Infinity;

                this.triA.fromBufferAttribute(pos, i00);
                this.triB.fromBufferAttribute(pos, i01);
                this.triC.fromBufferAttribute(pos, i10);
                if (this.localRay.intersectTriangle(this.triA, this.triB, this.triC, false, this.triHit)) {
                    const distSq = origin.distanceToSquared(this.triHit);
                    if (distSq < bestDistSq) {
                        bestDistSq = distSq;
                        this.bestHit.copy(this.triHit);
                    }
                }

                this.triA.fromBufferAttribute(pos, i01);
                this.triB.fromBufferAttribute(pos, i11);
                this.triC.fromBufferAttribute(pos, i10);
                if (this.localRay.intersectTriangle(this.triA, this.triB, this.triC, false, this.triHit)) {
                    const distSq = origin.distanceToSquared(this.triHit);
                    if (distSq < bestDistSq) {
                        bestDistSq = distSq;
                        this.bestHit.copy(this.triHit);
                    }
                }

                if (bestDistSq < Infinity) {
                    const point = this.bestHit.clone().applyMatrix4(terrain.matrixWorld);
                    return {point, distance: this.ray.ray.origin.distanceTo(point), object: terrain};
                }
            }

            if (tMaxX < tMaxZ) {
                tCur = tMaxX;
                tMaxX += tDeltaX;
                c += stepX;
            } else {
                tCur = tMaxZ;
                tMaxZ += tDeltaZ;
                r += stepZ;
            }
            if (c < 0 || c >= cols - 1 || r < 0 || r >= rows - 1 || tCur > tMax + 1e-5) {
                break;
            }
        }
        return null;
    }

    /**
     * Samples the vertical terrain surface height directly at a world XZ coordinate via O(1) bilinear lookup.
     * @param {number} x World X coordinate.
     * @param {number} z World Z coordinate.
     * @returns {number | null}
     */
    sampleTerrainY(x, z) {
        const {terrain} = this.trail;
        if (!terrain) {
            return 0;
        }
        if (!this.visibility.isVisible(terrain)) {
            return null;
        }
        const pos = terrain.geometry?.attributes?.position;
        if (pos) {
            if (!terrain.geometry.boundingBox) {
                terrain.geometry.computeBoundingBox();
            }
            const {min, max} = terrain.geometry.boundingBox;
            const params = terrain.geometry.parameters ?? {};
            const cols = (params.widthSegments ?? Math.round(Math.sqrt(pos.count)) - 1) + 1;
            const rows = (params.heightSegments ?? Math.round(pos.count / cols) - 1) + 1;
            if (cols >= 2 && rows >= 2 && cols * rows === pos.count) {
                terrain.updateWorldMatrix(true, false);
                this.invTerrain.copy(terrain.matrixWorld).invert();
                this.probeOrigin.set(x, 0, z).applyMatrix4(this.invTerrain);
                const spanX = Math.max(max.x - min.x, 1e-4);
                const spanZ = Math.max(max.z - min.z, 1e-4);
                const u = MathUtils.clamp((this.probeOrigin.x - min.x) / spanX, 0, 1) * (cols - 1);
                const v = MathUtils.clamp((this.probeOrigin.z - min.z) / spanZ, 0, 1) * (rows - 1);
                const c0 = Math.floor(u);
                const r0 = Math.floor(v);
                const c1 = Math.min(c0 + 1, cols - 1);
                const r1 = Math.min(r0 + 1, rows - 1);
                const fx = u - c0;
                const fz = v - r0;
                const y00 = pos.getY(r0 * cols + c0);
                const y10 = pos.getY(r0 * cols + c1);
                const y01 = pos.getY(r1 * cols + c0);
                const y11 = pos.getY(r1 * cols + c1);
                const y0 = y00 + (y10 - y00) * fx;
                const y1 = y01 + (y11 - y01) * fx;
                this.probeOrigin.y = y0 + (y1 - y0) * fz;
                this.probeOrigin.applyMatrix4(terrain.matrixWorld);
                return this.probeOrigin.y;
            }
        }
        this.probeOrigin.set(x, 5000, z);
        this.verticalRay.set(this.probeOrigin, this.downDirection);
        const hit = this.verticalRay.intersectObject(terrain, false)[0];
        return hit ? hit.point.y : null;
    }

    /**
     * Resolves the nearest visible, unlocked Modeling target (marker, scatter instance, or GLB model) under the ray.
     * @returns {{kind: 'marker', markerId: string, object: import('three').Object3D}
     * | {kind: 'instance', assetId: string, placementId: string}
     * | {kind: 'model', model: import('three').Object3D}
     * | null}
     */
    pickInteractiveTarget() {
        const {terrain, scatter, props} = this.trail;
        const batches = scatter ? [...scatter.assets.values()].flatMap(({group}) => group.children) : [];
        const candidates = [terrain, ...batches, props].filter((obj) => obj && this.visibility.isVisible(obj));
        const hit = this.ray.intersectObjects(candidates, true)
            .find(({object}) => this.visibility.isVisible(object));
        const marker = this.markers?.pick(this.ray);

        if (marker && marker.distance <= (hit?.distance ?? Infinity)) {
            const {markerId} = marker.object.userData;
            const object = this.markers.getMarkerObject(markerId);
            if (object && !this.visibility.isLocked(object)) {
                return {kind: 'marker', markerId, object};
            }
        }
        if (hit?.instanceId !== undefined && !this.visibility.isLocked(hit.object)) {
            const placementId = hit.object.userData.placementIds[hit.instanceId];
            const assetId = scatter?.placements.get(placementId)?.asset;
            if (assetId) {
                return {kind: 'instance', assetId, placementId};
            }
        }
        if (hit && hit.instanceId === undefined && hit.object !== terrain && props) {
            let model = hit.object;
            while (model.parent && model.parent !== props) {
                model = model.parent;
            }
            if (model.parent === props && !this.visibility.isLocked(model)) {
                return {kind: 'model', model};
            }
        }
        return null;
    }

    /**
     * Fast bounding-box-accelerated hover picking over unlocked markers and placed models.
     * Avoids brute-force CPU triangle raycasting against terrain (96k+ tris) and thousands of scatter grass blades.
     * @returns {{kind: 'marker', markerId: string, object: import('three').Object3D}
     * | {kind: 'model', model: import('three').Object3D}
     * | null}
     */
    pickHoverTarget() {
        let best = null;
        let bestDistance = Infinity;

        const marker = this.markers?.pick(this.ray);
        if (marker) {
            const {markerId} = marker.object.userData;
            const object = this.markers.getMarkerObject(markerId);
            if (object && !this.visibility.isLocked(object)) {
                best = {kind: 'marker', markerId, object};
                bestDistance = marker.distance;
            }
        }

        const {props} = this.trail;
        if (!props || !this.visibility.isVisible(props)) {
            return best;
        }

        const rayOrigin = this.ray.ray.origin;
        for (const model of props.children) {
            if (!this.visibility.isVisible(model) || this.visibility.isLocked(model)) {
                continue;
            }
            this.hoverBox.makeEmpty();
            let triangleCount = 0;
            model.traverse((child) => {
                if (!child.isMesh || !child.visible || child.userData.isEditorHelper || child.userData.excludeFromBounds) {
                    return;
                }
                const {geometry} = child;
                if (!geometry.boundingBox) {
                    geometry.computeBoundingBox();
                }
                this.meshBox.copy(geometry.boundingBox).applyMatrix4(child.matrixWorld);
                this.hoverBox.union(this.meshBox);
                const count = geometry.index ? geometry.index.count : (geometry.attributes.position?.count ?? 0);
                triangleCount += count / 3;
            });

            if (this.hoverBox.isEmpty()) {
                continue;
            }
            const boxHit = this.ray.ray.intersectBox(this.hoverBox, this.hoverPoint);
            if (!boxHit) {
                continue;
            }
            const boxDistance = rayOrigin.distanceTo(boxHit);
            if (boxDistance >= bestDistance) {
                continue;
            }

            if (triangleCount > HOVER_EXACT_TRIANGLE_LIMIT) {
                best = {kind: 'model', model};
                bestDistance = boxDistance;
                continue;
            }

            const meshHit = this.ray.intersectObject(model, true)
                .find(({object}) => this.visibility.isVisible(object));
            if (meshHit && meshHit.distance < bestDistance) {
                best = {kind: 'model', model};
                bestDistance = meshHit.distance;
            }
        }

        return best;
    }

}
