import {Vector3} from 'three';

/**
 * Reusable Y-axis camera billboard helper for orienting 3D objects toward the active camera.
 */
export class Billboard {
    cameraWorldPosition = new Vector3();
    cameraLocalPosition = new Vector3();

    /**
     * Rotates a single object around its local Y axis so its +Z front faces the camera.
     * @param {import('three').Object3D} object Target object inside a scene or group.
     * @param {import('three').Camera} camera Active camera.
     * @param {number[]} [baseRotation=[0, 0, 0]] Base Euler rotation [x, y, z] whose X and Z axes are preserved.
     */
    orientY(object, camera, baseRotation = [0, 0, 0]) {
        if (!object?.parent || !camera) {
            return;
        }
        camera.getWorldPosition(this.cameraWorldPosition);
        this.applyYaw(object, baseRotation);
    }

    /**
     * Rotates multiple billboard objects around their local Y axes using one shared camera position read.
     * @param {Iterable<{object: import('three').Object3D, baseRotation?: number[]}>} entries Objects to orient.
     * @param {import('three').Camera} camera Active camera.
     */
    orientManyY(entries, camera) {
        if (!camera) {
            return;
        }
        let cameraRead = false;
        for (const {object, baseRotation = [0, 0, 0]} of entries) {
            if (!object?.parent) {
                continue;
            }
            if (!cameraRead) {
                camera.getWorldPosition(this.cameraWorldPosition);
                cameraRead = true;
            }
            this.applyYaw(object, baseRotation);
        }
    }

    /**
     * Computes and applies local Y yaw toward the cached cameraWorldPosition.
     * @param {import('three').Object3D} object Target object with a valid parent.
     * @param {number[]} baseRotation Base Euler rotation [x, y, z].
     */
    applyYaw(object, baseRotation) {
        object.parent.updateWorldMatrix(true, false);
        this.cameraLocalPosition.copy(this.cameraWorldPosition);
        object.parent.worldToLocal(this.cameraLocalPosition);
        const dx = this.cameraLocalPosition.x - object.position.x;
        const dz = this.cameraLocalPosition.z - object.position.z;
        if (dx * dx + dz * dz > 1e-8) {
            const [rx = 0, , rz = 0] = baseRotation;
            object.rotation.set(rx, Math.atan2(dx, dz), rz);
        }
    }
}
