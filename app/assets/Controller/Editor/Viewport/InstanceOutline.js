import {Box3, BoxGeometry, EdgesGeometry, LineBasicMaterial, LineSegments, Matrix4, Vector3} from 'three';
import {Visibility} from './Visibility.js';

export class InstanceOutline {

    constructor(scene, world, color) {
        this.world = world;
        this.visibility = new Visibility();
        this.instanceMatrix = new Matrix4();
        this.boundsMatrix = new Matrix4();
        this.objectBounds = new Box3();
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
        this.edges.renderOrder = Infinity;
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
     * Matches the current render slot after transforms, selection changes, or a batch rebuild.
     */
    update(id, model) {
        if (model) {
            this.edges.visible = this.visibility.isVisible(model) && !this.objectBounds.setFromObject(model).isEmpty();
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
     * Removes the outline and releases its rendering resources.
     */
    dispose() {
        this.edges.removeFromParent();
        this.edges.geometry.dispose();
        this.edges.material.dispose();
    }

}
