import {PROJECTION_FIELDS} from './Constants.js';

export class CameraDocument {

    /**
     * Captures the editor camera and orbit target.
     */
    snapshotCamera(camera, target) {
        return {
            position: camera.position.toArray(),
            target: target.toArray(),
            projection: Object.fromEntries(PROJECTION_FIELDS.map((key) => [key, camera[key]]))
        };
    }

    /**
     * Checks a camera snapshot and returns only the supported fields.
     */
    validateCamera(camera) {
        const {position, target, projection} = camera ?? {};
        if (!this.isPosition(position) || !this.isPosition(target)
            || !PROJECTION_FIELDS.every((key) => Number.isFinite(projection?.[key]))) {
            throw new Error('Die Datei enthält unvollständige Kamerawerte.');
        }
        const distance = Math.hypot(...position.map((coordinate, index) => coordinate - target[index]));
        const {fov, aspect, near, far, zoom} = projection;
        if (!Number.isFinite(distance) || distance === 0 || fov <= 0 || fov >= 180
            || aspect <= 0 || near <= 0 || far <= near || zoom <= 0) {
            throw new Error('Die Datei enthält ungültige Kamerawerte.');
        }
        return {position, target, projection: {fov, aspect, near, far, zoom}};
    }

    /**
     * Checks whether the value contains three finite coordinates.
     */
    isPosition(value) {
        return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
    }

}
