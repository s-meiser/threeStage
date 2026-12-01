import {OrbitControls} from "three/addons/controls/OrbitControls.js";

export class DefaultOrbitControls {
    constructor(camera, canvas, schedule) {
        this.controls = new OrbitControls(camera.object, canvas);
        this.target = camera.target;
        this.schedule = schedule;
    }

    setOrbitControls() {
        const {controls, target, schedule} = this;
        controls.target.copy(target);
        controls.minDistance = 0.35;
        controls.maxDistance = 90;
        controls.zoomToCursor = true;
        controls.update();
        controls.addEventListener('change', schedule);
        return controls;
    }
}
