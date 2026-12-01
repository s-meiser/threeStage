import {Vector3} from 'three';
import {MOVE_SPEED, MOVEMENT_KEYS} from '../Data/Constants.js';

/** Handles keyboard input for the free camera view. */
export class InputControls {
    pressed = new Set();
    lastFrame = 0;
    forward = new Vector3();
    right = new Vector3();
    offset = new Vector3();

    /**
     * @param {import('three/addons/controls/OrbitControls.js').OrbitControls} controls Active orbit controls.
     * @param {() => void} schedule Requests a frame when movement starts.
     * @param {AbortSignal} signal Removes the listeners when the viewer closes.
     */
    constructor(controls, schedule, signal) {
        this.controls = controls;
        this.schedule = schedule;
        window.addEventListener('keydown', this.press, {signal});
        window.addEventListener('keyup', this.release, {signal});
        window.addEventListener('blur', this.clear, {signal});
        document.addEventListener('visibilitychange', this.clear, {signal});
    }

    /** @returns {boolean} Whether a movement key is held down. */
    get active() {
        return this.pressed.size > 0;
    }

    /** @param {KeyboardEvent} event Key press event. */
    press = (event) => {
        if (!MOVEMENT_KEYS.has(event.code) || event.altKey || event.ctrlKey || event.metaKey
            || (event.target instanceof HTMLElement
                && (event.target.isContentEditable || event.target.closest('input, select, textarea')))) {
            return;
        }
        event.preventDefault();
        if (event.repeat) {
            return;
        }

        if (!this.active) {
            this.lastFrame = performance.now();
        }
        this.pressed.add(event.code);
        // Ein kurzes Antippen wirkt auch dann, wenn beide Tastenereignisse im selben Frame liegen.
        this.move(MOVE_SPEED / 60);
        this.schedule();
    };

    /** @param {KeyboardEvent} event Key release event. */
    release = (event) => {
        this.pressed.delete(event.code);
    };

    /** Stops movement when the window loses focus. */
    clear = () => {
        this.pressed.clear();
    };

    /**
     * Moves the camera at a constant speed while a movement key is held down.
     * @param {number} time Animation frame timestamp in milliseconds.
     */
    update(time) {
        if (this.active) {
            const elapsed = Math.max(0, Math.min(time - this.lastFrame, 50)) / 1000;
            this.lastFrame = time;
            this.move(MOVE_SPEED * elapsed);
        }
    }

    /**
     * W and S move the camera along the world Y axis. A and D move it along its local X axis.
     * Q and E move it forward and backward along its local Z axis.
     * @param {number} distance Distance to move in world units.
     */
    move(distance) {
        const {object: camera, target} = this.controls;
        const lateral = Number(this.pressed.has('KeyD')) - Number(this.pressed.has('KeyA'));
        const vertical = Number(this.pressed.has('KeyW')) - Number(this.pressed.has('KeyS'));
        const depth = Number(this.pressed.has('KeyQ')) - Number(this.pressed.has('KeyE'));

        camera.getWorldDirection(this.forward);
        this.right.setFromMatrixColumn(camera.matrixWorld, 0);
        this.offset.copy(camera.up).multiplyScalar(vertical)
            .addScaledVector(this.right, lateral).addScaledVector(this.forward, depth);
        this.offset.normalize().multiplyScalar(distance);

        camera.position.add(this.offset);
        target.add(this.offset);
        this.controls.update();
    }
}
