import {PerspectiveCamera, Vector3} from 'three';
import {DEFAULT_CAMERA_POSE} from '../Data/Constants.js';

export class DefaultCamera {

    constructor() {
        this.object = new PerspectiveCamera(44, 1, .1, 120);
        this.target = new Vector3().fromArray(DEFAULT_CAMERA_POSE.target);
        this.object.position.fromArray(DEFAULT_CAMERA_POSE.position);
        this.object.lookAt(this.target);
    }

    /**
     * Updates the projection for the visible canvas size.
     */
    resize(width, height, mobile, {aspect = width / height, fov = mobile ? 51 : 44} = {}) {
        this.object.aspect = aspect;
        this.object.fov = fov;
        this.object.updateProjectionMatrix();
    }

}
