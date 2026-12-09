import {
    Box3,
    BoxGeometry,
    BufferAttribute,
    BufferGeometry,
    EdgesGeometry,
    Group,
    Line,
    LineBasicMaterial,
    LineSegments,
    MathUtils,
    Matrix4,
    Vector3
} from 'three';

const RING_SEGMENTS = 64;
const RING_LIFT = 0.06;

/**
 * Renders live 3D viewport placement previews (Photoshop-style terrain-conforming brush radius &
 * hardness rings for terrain sculpt/paint tools, plus 3D bounding-box & footprint previews for
 * models, procedural grass, and waypoint pins).
 */
export class PlacementPreview {
    invTerrain = new Matrix4();
    probe = new Vector3();
    sourceBox = new Box3();
    meshBox = new Box3();
    boxSize = new Vector3();
    boxCenter = new Vector3();

    /**
     * @param {import('three').Scene} scene Active Three.js scene.
     * @param {string} [color='#8ed8f5'] Primary editor accent color.
     */
    constructor(scene, color = '#8ed8f5') {
        this.defaultColor = color;
        this.root = new Group();
        this.root.name = 'PlacementPreview';
        this.root.userData.isEditorHelper = true;
        this.root.visible = false;

        this.outerMaterial = new LineBasicMaterial({
            color,
            transparent: true,
            opacity: 0.95,
            depthTest: true,
            depthWrite: false,
            fog: false,
            toneMapped: false
        });
        this.innerMaterial = new LineBasicMaterial({
            color,
            transparent: true,
            opacity: 0.45,
            depthTest: true,
            depthWrite: false,
            fog: false,
            toneMapped: false
        });
        this.boxMaterial = new LineBasicMaterial({
            color,
            transparent: true,
            opacity: 0.9,
            depthTest: false,
            depthWrite: false,
            fog: false,
            toneMapped: false
        });

        this.outerRing = this.createRing(this.outerMaterial, 999996);
        this.innerRing = this.createRing(this.innerMaterial, 999995);
        this.centerRing = this.createRing(this.outerMaterial, 999997, 16);

        const unitBox = new BoxGeometry(1, 1, 1);
        const edgesGeo = new EdgesGeometry(unitBox);
        unitBox.dispose();
        this.boxWireframe = new LineSegments(edgesGeo, this.boxMaterial);
        this.boxWireframe.userData.isEditorHelper = true;
        this.boxWireframe.renderOrder = 999996;
        this.boxWireframe.visible = false;

        this.root.add(this.outerRing, this.innerRing, this.centerRing, this.boxWireframe);
        scene.add(this.root);
    }

    /**
     * Allocates a reusable terrain-conforming closed Line ring (WebGPU does not support LineLoop).
     * @param {LineBasicMaterial} material Ring line material.
     * @param {number} renderOrder Render priority.
     * @param {number} [segments=RING_SEGMENTS] Number of segments around the circle.
     * @returns {Line}
     */
    createRing(material, renderOrder, segments = RING_SEGMENTS) {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(new Float32Array((segments + 1) * 3), 3));
        const loop = new Line(geometry, material);
        loop.userData.isEditorHelper = true;
        loop.renderOrder = renderOrder;
        loop.frustumCulled = false;
        return loop;
    }

    /**
     * Hides all active 3D placement previews.
     */
    hide() {
        this.root.visible = false;
    }

    /**
     * Samples the world Y elevation on a regular terrain heightfield grid via fast bilinear interpolation.
     * @param {import('three').Mesh} terrain Live terrain mesh.
     * @param {number} worldX World X coordinate.
     * @param {number} worldZ World Z coordinate.
     * @param {number} fallbackY Fallback world Y when terrain grid metadata is unavailable.
     * @param {object} grid Precomputed terrain grid cache.
     * @returns {number}
     */
    sampleTerrainWorldY(terrain, worldX, worldZ, fallbackY, grid) {
        if (!grid) {
            return fallbackY;
        }
        this.probe.set(worldX, 0, worldZ).applyMatrix4(this.invTerrain);
        const u = MathUtils.clamp((this.probe.x - grid.minX) / grid.spanX, 0, 1) * (grid.cols - 1);
        const v = MathUtils.clamp((this.probe.z - grid.minZ) / grid.spanZ, 0, 1) * (grid.rows - 1);
        const c0 = Math.floor(u);
        const r0 = Math.floor(v);
        const c1 = Math.min(c0 + 1, grid.cols - 1);
        const r1 = Math.min(r0 + 1, grid.rows - 1);
        const fx = u - c0;
        const fz = v - r0;
        const pos = grid.positions;
        const y00 = pos.getY(r0 * grid.cols + c0);
        const y10 = pos.getY(r0 * grid.cols + c1);
        const y01 = pos.getY(r1 * grid.cols + c0);
        const y11 = pos.getY(r1 * grid.cols + c1);
        const y0 = y00 + (y10 - y00) * fx;
        const y1 = y01 + (y11 - y01) * fx;
        this.probe.y = y0 + (y1 - y0) * fz;
        this.probe.applyMatrix4(terrain.matrixWorld);
        return this.probe.y;
    }

    /**
     * Prepares terrain grid lookup metadata once per preview update.
     * @param {import('three').Mesh | null} terrain Active terrain mesh.
     * @returns {object | null}
     */
    prepareTerrainGrid(terrain) {
        const positions = terrain?.geometry?.attributes?.position;
        if (!positions) {
            return null;
        }
        terrain.updateWorldMatrix(true, false);
        this.invTerrain.copy(terrain.matrixWorld).invert();
        if (!terrain.geometry.boundingBox) {
            terrain.geometry.computeBoundingBox();
        }
        const {min, max} = terrain.geometry.boundingBox;
        const params = terrain.geometry.parameters ?? {};
        const cols = (params.widthSegments ?? Math.round(Math.sqrt(positions.count)) - 1) + 1;
        const rows = (params.heightSegments ?? Math.round(positions.count / cols) - 1) + 1;
        return {
            positions,
            cols,
            rows,
            minX: min.x,
            minZ: min.z,
            spanX: Math.max(max.x - min.x, 1e-4),
            spanZ: Math.max(max.z - min.z, 1e-4)
        };
    }

    /**
     * Writes a terrain-conforming closed circle of the given world radius into a Line geometry.
     * @param {Line} ring Target ring mesh.
     * @param {import('three').Mesh} terrain Live terrain mesh.
     * @param {Vector3} center World center point.
     * @param {number} radius Circle radius in meters.
     * @param {number} lift Vertical offset above terrain surface.
     * @param {object | null} grid Prepared terrain grid lookup.
     */
    updateRingGeometry(ring, terrain, center, radius, lift, grid) {
        const attr = ring.geometry.attributes.position;
        const segments = attr.count - 1;
        for (let i = 0; i <= segments; i++) {
            const angle = (i / segments) * Math.PI * 2;
            const wx = center.x + Math.cos(angle) * radius;
            const wz = center.z + Math.sin(angle) * radius;
            const wy = this.sampleTerrainWorldY(terrain, wx, wz, center.y, grid) + lift;
            attr.setXYZ(i, wx, wy, wz);
        }
        attr.needsUpdate = true;
    }

    /**
     * Displays Photoshop-style concentric 3D brush rings (outer radius + inner hardness core) conformed to the terrain.
     * @param {import('three').Mesh} terrain Active terrain mesh.
     * @param {Vector3} worldCenter World-space pointer hit on the terrain.
     * @param {object} options Ring configuration.
     * @param {number} options.radius Outer brush radius in meters.
     * @param {number | null} [options.hardness=null] Optional hardness percentage (0..100) driving the inner ring.
     * @param {string} [options.color] Optional hex tint override.
     */
    showBrushRing(terrain, worldCenter, {radius, hardness = null, color = this.defaultColor}) {
        const safeRadius = Math.max(0.1, Number(radius) || 1);
        const grid = this.prepareTerrainGrid(terrain);

        this.outerMaterial.color.set(color);
        this.innerMaterial.color.set(color);

        this.updateRingGeometry(this.outerRing, terrain, worldCenter, safeRadius, RING_LIFT, grid);
        this.outerRing.visible = true;

        if (hardness !== null && Number.isFinite(hardness)) {
            const innerFraction = MathUtils.clamp(hardness / 100, 0.05, 0.96);
            this.updateRingGeometry(this.innerRing, terrain, worldCenter, safeRadius * innerFraction, RING_LIFT + 0.008, grid);
            this.innerRing.visible = true;
        } else {
            this.innerRing.visible = false;
        }

        const dotRadius = MathUtils.clamp(safeRadius * 0.04, 0.04, 0.22);
        this.updateRingGeometry(this.centerRing, terrain, worldCenter, dotRadius, RING_LIFT + 0.012, grid);
        this.centerRing.visible = true;
        this.boxWireframe.visible = false;
        this.root.visible = true;
    }

    /**
     * Displays a live 3D bounding-box wireframe and ground footprint ring at the target terrain position
     * for an armed model, procedural grass patch, or waypoint marker.
     * @param {import('three').Mesh} terrain Active terrain mesh.
     * @param {Vector3} worldCenter World-space pointer hit on the terrain.
     * @param {object} options Preview dimensions and transform.
     * @param {import('three').Object3D | null} [options.sourceObject=null] Source prefab model to measure.
     * @param {number | null} [options.targetHeight=null] Catalog normalization height matching ModelingWorkspace.addModel.
     * @param {[number, number, number]} [options.fallbackSize=[0.7, 1.3, 0.25]] Fallback box size when no prefab is loaded.
     * @param {number} [options.scale=1] Live uniform scale multiplier from the options bar.
     * @param {number} [options.rotationY=0] Live Y rotation in radians.
     * @param {string} [options.color] Optional hex accent override.
     */
    showPlacementBox(terrain, worldCenter, {
        sourceObject = null,
        targetHeight = null,
        fallbackSize = [0.7, 1.3, 0.25],
        scale = 1,
        rotationY = 0,
        color = this.defaultColor
    }) {
        const safeScale = Math.max(0.05, Number(scale) || 1);
        this.boxSize.set(...fallbackSize);
        this.boxCenter.set(0, fallbackSize[1] * 0.5, 0);

        if (sourceObject) {
            this.sourceBox.makeEmpty();
            sourceObject.updateWorldMatrix(true, true);
            sourceObject.traverse((child) => {
                if (!child.isMesh || !child.visible || child.userData.isEditorHelper || child.userData.excludeFromBounds) {
                    return;
                }
                if (!child.geometry.boundingBox) {
                    child.geometry.computeBoundingBox();
                }
                this.meshBox.copy(child.geometry.boundingBox).applyMatrix4(child.matrixWorld);
                this.sourceBox.union(this.meshBox);
            });
            if (!this.sourceBox.isEmpty()) {
                this.sourceBox.getSize(this.boxSize);
                const baseScale = targetHeight > 0 && this.boxSize.y > 0
                    ? targetHeight / this.boxSize.y
                    : 1;
                // Match ModelingWorkspace.addModel: normalize height and anchor bottom-center onto terrain hit.
                this.boxSize.multiplyScalar(baseScale);
                this.boxCenter.set(0, this.boxSize.y * 0.5, 0);
            }
        }

        const sx = Math.max(0.08, this.boxSize.x * safeScale);
        const sy = Math.max(0.08, this.boxSize.y * safeScale);
        const sz = Math.max(0.08, this.boxSize.z * safeScale);

        const cosY = Math.cos(rotationY);
        const sinY = Math.sin(rotationY);
        const offsetX = (this.boxCenter.x * cosY + this.boxCenter.z * sinY) * safeScale;
        const offsetZ = (-this.boxCenter.x * sinY + this.boxCenter.z * cosY) * safeScale;
        const offsetY = this.boxCenter.y * safeScale;

        this.boxMaterial.color.set(color);
        this.boxWireframe.position.set(
            worldCenter.x + offsetX,
            worldCenter.y + offsetY,
            worldCenter.z + offsetZ
        );
        this.boxWireframe.rotation.set(0, rotationY, 0);
        this.boxWireframe.scale.set(sx, sy, sz);
        this.boxWireframe.visible = true;

        // Draw a subtle terrain-conforming footprint ring underneath so slope fit is immediately visible.
        const footprintRadius = Math.max(0.18, Math.hypot(sx, sz) * 0.5);
        const grid = this.prepareTerrainGrid(terrain);
        this.innerMaterial.color.set(color);
        this.updateRingGeometry(this.innerRing, terrain, worldCenter, footprintRadius, RING_LIFT, grid);
        this.innerRing.visible = true;
        this.outerRing.visible = false;
        this.centerRing.visible = false;
        this.root.visible = true;
    }

    /**
     * Releases preview geometries and materials and removes the helper group from the scene.
     */
    dispose() {
        this.root.removeFromParent();
        this.outerRing.geometry.dispose();
        this.innerRing.geometry.dispose();
        this.centerRing.geometry.dispose();
        this.boxWireframe.geometry.dispose();
        this.outerMaterial.dispose();
        this.innerMaterial.dispose();
        this.boxMaterial.dispose();
    }

}
