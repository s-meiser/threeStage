import {Box3, BoxGeometry, EdgesGeometry, LineBasicMaterial, LineSegments, Matrix4, Vector3} from 'three';
import {Visibility} from './Visibility.js';

export class InstanceOutline {

    /**
     * @param {import('three').Scene} scene Active scene.
     * @param {import('../World/ScatterWorld.js').ScatterWorld | null} world Optional scatter world.
     * @param {string} color Outline hex color.
     * @param {number} [renderOrder=Infinity] Render order so selection stays above hover outlines.
     */
    constructor(scene, world, color, renderOrder = Infinity) {
        this.world = world;
        this.visibility = new Visibility();
        this.instanceMatrix = new Matrix4();
        this.boundsMatrix = new Matrix4();
        this.objectBounds = new Box3();
        this.meshBounds = new Box3();
        this.center = new Vector3();
        this.size = new Vector3();

        const box = new BoxGeometry(1, 1, 1);
        const geometry = new EdgesGeometry(box);
        box.dispose();
        const material = new LineBasicMaterial({
            color, depthTest: false, depthWrite: false, transparent: true, fog: false, toneMapped: false
        });
        this.edges = new LineSegments(geometry, material);
        this.edges.userData.isEditorHelper = true;
        this.edges.visible = false;
        this.edges.renderOrder = renderOrder;
        this.edges.matrixAutoUpdate = false;
        this.edges.matrixWorldAutoUpdate = false;
        scene.add(this.edges);
    }

    /**
     * Updates the scatter world reference after switching scene templates.
     */
    setWorld(world) {
        this.world = world;
        this.edges.visible = false;
    }

    /**
     * Matches the current render slot, model, or waypoint marker after transforms or selection changes.
     * @param {string | undefined} id Selected scatter placement ID.
     * @param {import('three').Object3D | null | undefined} target Selected GLB model or waypoint marker root.
     */
    update(id, target) {
        if (target) {
            this.edges.visible = this.visibility.isVisible(target)
                && !this.computeObjectBounds(target, this.objectBounds).isEmpty();
            if (this.edges.visible) {
                this.objectBounds.getCenter(this.center);
                this.objectBounds.getSize(this.size);
                this.edges.matrixWorld.makeScale(this.size.x, this.size.y, this.size.z).setPosition(this.center);
            }
            return;
        }
        const slot = this.world?.slots.get(id);
        if (!slot || !this.visibility.isVisible(slot.mesh)) {
            this.edges.visible = false;
            return;
        }
        const {mesh, index} = slot;
        if (!mesh.geometry.boundingBox) {
            mesh.geometry.computeBoundingBox();
        }
        const bounds = mesh.geometry.boundingBox;
        bounds.getCenter(this.center);
        bounds.getSize(this.size);
        this.boundsMatrix.makeScale(this.size.x, this.size.y, this.size.z).setPosition(this.center);
        mesh.updateWorldMatrix(true, false);
        mesh.getMatrixAt(index, this.instanceMatrix);
        this.edges.matrixWorld.copy(mesh.matrixWorld).multiply(this.instanceMatrix).multiply(this.boundsMatrix);
        this.edges.visible = true;
    }

    /**
     * Computes a tight world-space bounding box over visible non-helper meshes inside a target subtree.
     * @param {import('three').Object3D} root Root object to measure.
     * @param {Box3} target Output Box3 populated in place.
     * @returns {Box3}
     */
    computeObjectBounds(root, target) {
        target.makeEmpty();
        root.updateWorldMatrix(true, true);
        root.traverse((child) => {
            if (!child.isMesh || !child.visible || child.userData.isEditorHelper || child.userData.excludeFromBounds) {
                return;
            }
            if (!child.geometry.boundingBox) {
                child.geometry.computeBoundingBox();
            }
            this.meshBounds.copy(child.geometry.boundingBox).applyMatrix4(child.matrixWorld);
            target.union(this.meshBounds);
        });
        return target;
    }

    /**
     * Removes the outline and releases its rendering resources.
     */
    dispose() {
        this.edges.removeFromParent();
        this.edges.geometry.dispose();
        this.edges.material.dispose();
    }

}
