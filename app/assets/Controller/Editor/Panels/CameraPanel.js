import {CLIP_GAP} from '../Data/Constants.js';

/** Binds the camera fields rendered by Twig to the active camera and orbit controls. */
export class CameraPanel {
    /** @type {{aspect?: number, fov?: number}} Projection values overridden by the user. */
    projectionOverrides = {};

    /**
     * @param {HTMLElement} panel Root of the camera panel.
     * @param {import('three').PerspectiveCamera} camera Active perspective camera.
     * @param {import('three/addons/controls/OrbitControls.js').OrbitControls} controls Active orbit controls.
     * @param {() => void} schedule Requests a render frame after an edit.
     * @param {AbortSignal} signal Removes field listeners when the scene closes.
     */
    constructor(panel, camera, controls, schedule, signal) {
        this.camera = camera;
        this.controls = controls;
        this.schedule = schedule;
        this.minOrbitDistance = controls.minDistance;
        this.maxOrbitDistance = controls.maxDistance;
        const models = {position: camera.position, target: controls.target, projection: camera};

        /** @type {CameraField[]} */
        this.fields = [...panel.querySelectorAll('[data-camera-field]')].map((row) => {
            const [group, property] = row.dataset.cameraField.split('.');
            return {
                group,
                property,
                model: models[group],
                number: row.querySelector('input[type="number"]'),
                range: row.querySelector('input[type="range"]'),
                precision: Number(row.dataset.precision)
            };
        });

        this.nearField = this.fields.find(({group, property}) => group === 'projection' && property === 'near');
        this.farField = this.fields.find(({group, property}) => group === 'projection' && property === 'far');
        this.nearMaximum = Number(this.nearField?.range.max);
        this.farMinimum = Number(this.farField?.range.min);
        this.updateClipBounds();

        for (const field of this.fields) {
            field.number.addEventListener('input', () => this.apply(field, field.number.valueAsNumber), {signal});
            field.range.addEventListener('input', () => this.apply(field, field.range.valueAsNumber), {signal});
            field.number.addEventListener('blur', () => this.refresh(), {signal});
            field.number.addEventListener('keydown', (event) => {
                if (event.key === 'Enter') {
                    field.number.blur();
                }
            }, {signal});
        }
    }

    /**
     * Applies a valid numeric edit within the field's current bounds.
     * @param {CameraField} field Field that received an edit.
     * @param {number} value Numeric value from the input or slider.
     */
    apply(field, value) {
        if (!Number.isFinite(value)) {
            return;
        }

        const {group, model, property, range} = field;
        const next = Math.max(Number(range.min), Math.min(Number(range.max), value));
        model[property] = next;
        if (group === 'projection') {
            if (property === 'aspect' || property === 'fov') {
                this.projectionOverrides[property] = next;
            }
            this.updateClipBounds();
            this.camera.updateProjectionMatrix();
        } else {
            this.updateOrbit();
        }
        this.schedule();
    }

    /**
     * Applies a previously validated camera snapshot.
     *
     * @param param0
     * @param param0.position
     * @param param0.target
     * @param param0.projection
     * @param overrides
     */
    restore({position, target, projection}, overrides = {fov: projection.fov, aspect: projection.aspect}) {
        this.camera.position.fromArray(position);
        this.controls.target.fromArray(target);
        Object.assign(this.camera, projection);
        this.projectionOverrides = overrides;
        this.updateOrbit();
        this.updateClipBounds();
        this.camera.updateProjectionMatrix();
        this.schedule();
    }

    /** Updates orbit limits to include the current camera pose. */
    updateOrbit() {
        const distance = this.camera.position.distanceTo(this.controls.target);
        this.controls.minDistance = Math.min(this.minOrbitDistance, Math.max(.001, distance));
        this.controls.maxDistance = Math.max(this.maxOrbitDistance, distance);
        this.controls.update();
    }

    /** Keeps the near clipping plane strictly in front of the far clipping plane. */
    updateClipBounds() {
        if (this.nearField) {
            const max = Math.min(this.nearMaximum, this.camera.far - CLIP_GAP);
            this.nearField.number.max = this.nearField.range.max = String(max);
        }
        if (this.farField) {
            const min = Math.max(this.farMinimum, this.camera.near + CLIP_GAP);
            this.farField.number.min = this.farField.range.min = String(min);
        }
    }

    /** Refreshes the controls without interrupting typing in the focused number field. */
    refresh() {
        for (const {model, property, number, range, precision} of this.fields) {
            const value = model[property];
            range.valueAsNumber = value;
            if (document.activeElement !== number) {
                number.value = value.toFixed(precision);
            }
        }
    }
}
