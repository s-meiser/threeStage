import {MathUtils} from 'three';

/**
 * Manages the Photoshop-style horizontal tool options bar shown beneath the menu bar
 * whenever a Modeling placement or terrain sculpting tool is active.
 */
export class PlacementOptionsBar {
    static DEFAULTS = {
        scale: 100,
        scaleJitter: 0,
        rotation: 0,
        randomRotation: false,
        receiveWind: false,
        markerScale: 100,
        markerRotation: 0,
        markerBillboard: false,
        terrainRadius: 6,
        terrainStrength: 2.2,
        continuous: false
    };

    /**
     * @param {HTMLElement | null} root Tool options bar container.
     * @param {object} options Callbacks and lifecycle signal.
     * @param {() => void} [options.onCancel] Ends active placement mode when clicking Done.
     * @param {AbortSignal} options.signal Cleans up DOM listeners on editor disposal.
     */
    constructor(root, {onCancel = null, signal}) {
        this.root = root;
        this.mode = null;
        this.defaultReceiveWind = false;
        this.state = {...PlacementOptionsBar.DEFAULTS};
        this.inputs = new Map();

        if (!root) {
            return;
        }

        this.iconEl = root.querySelector('[data-tool-options-icon]');
        this.labelEl = root.querySelector('[data-tool-options-label]');
        this.groups = {
            model: root.querySelector('[data-tool-options-group="model"]'),
            marker: root.querySelector('[data-tool-options-group="marker"]'),
            terrain: root.querySelector('[data-tool-options-group="terrain"]')
        };
        this.inputs = new Map(
            [...root.querySelectorAll('[data-tool-opt]')].map((input) => [input.dataset.toolOpt, input])
        );

        root.addEventListener('input', this.onInputChange, {signal});
        root.addEventListener('change', this.onInputChange, {signal});
        root.querySelector('[data-tool-opt-reset]')?.addEventListener('click', () => this.resetCurrentMode(), {signal});
        root.querySelector('[data-tool-opt-cancel]')?.addEventListener('click', () => onCancel?.(), {signal});
        this.syncInputs();
    }

    /**
     * Updates internal option state whenever an input inside the bar changes.
     * @param {Event} event Input or change event.
     */
    onInputChange = (event) => {
        const input = event.target.closest?.('[data-tool-opt]');
        if (!input) {
            return;
        }
        const key = input.dataset.toolOpt;
        if (input.type === 'checkbox') {
            this.state[key] = input.checked;
        } else {
            const parsed = Number(input.value);
            if (Number.isFinite(parsed)) {
                const min = input.min !== '' ? Number(input.min) : -Infinity;
                const max = input.max !== '' ? Number(input.max) : Infinity;
                this.state[key] = MathUtils.clamp(parsed, min, max);
            }
        }
        this.syncDisabledStates();
    };

    /**
     * Reveals the bar configured for the active placement mode and asset.
     * @param {object} config Active placement descriptor.
     * @param {'model' | 'marker' | 'terrain'} config.mode Tool option group to display.
     * @param {string} config.label Display name of the selected asset or generator.
     * @param {string} [config.icon='fa-solid fa-cube'] Font Awesome icon classes.
     * @param {boolean} [config.defaultReceiveWind=false] Asset's default wind opt-in state.
     * @param {number} [config.defaultTerrainRadius] Optional generator default radius.
     * @param {number} [config.defaultTerrainStrength] Optional generator default strength.
     */
    show({
        mode,
        label,
        icon = 'fa-solid fa-cube',
        defaultReceiveWind = false,
        defaultTerrainRadius,
        defaultTerrainStrength
    }) {
        this.mode = mode;
        this.defaultReceiveWind = Boolean(defaultReceiveWind);
        if (mode === 'model') {
            this.state.receiveWind = this.defaultReceiveWind;
        }
        if (mode === 'terrain') {
            if (Number.isFinite(defaultTerrainRadius) && this.state.terrainRadius === PlacementOptionsBar.DEFAULTS.terrainRadius) {
                this.state.terrainRadius = defaultTerrainRadius;
            }
            if (Number.isFinite(defaultTerrainStrength) && this.state.terrainStrength === PlacementOptionsBar.DEFAULTS.terrainStrength) {
                this.state.terrainStrength = defaultTerrainStrength;
            }
        }
        if (!this.root) {
            return;
        }
        if (this.iconEl) {
            this.iconEl.className = icon;
        }
        if (this.labelEl) {
            this.labelEl.textContent = label;
        }
        for (const [key, element] of Object.entries(this.groups)) {
            if (element) {
                element.hidden = key !== mode;
            }
        }
        this.syncInputs();
        this.root.hidden = false;
    }

    /**
     * Hides the tool options bar when placement mode finishes or Modeling deactivates.
     */
    hide() {
        this.mode = null;
        if (this.root) {
            this.root.hidden = true;
        }
    }

    /**
     * Resets the visible option group's controls back to their defaults.
     */
    resetCurrentMode() {
        const d = PlacementOptionsBar.DEFAULTS;
        if (this.mode === 'model') {
            this.state.scale = d.scale;
            this.state.scaleJitter = d.scaleJitter;
            this.state.rotation = d.rotation;
            this.state.randomRotation = d.randomRotation;
            this.state.receiveWind = this.defaultReceiveWind;
        } else if (this.mode === 'marker') {
            this.state.markerScale = d.markerScale;
            this.state.markerRotation = d.markerRotation;
            this.state.markerBillboard = d.markerBillboard;
        } else if (this.mode === 'terrain') {
            this.state.terrainRadius = d.terrainRadius;
            this.state.terrainStrength = d.terrainStrength;
        }
        this.state.continuous = d.continuous;
        this.syncInputs();
    }

    /**
     * Pushes current state values into all form inputs and updates dependent disabled states.
     */
    syncInputs() {
        for (const [key, input] of this.inputs) {
            if (input.type === 'checkbox') {
                input.checked = Boolean(this.state[key]);
            } else {
                input.value = String(this.state[key]);
            }
        }
        this.syncDisabledStates();
    }

    /**
     * Disables fixed Y-rotation input when random rotation is enabled.
     */
    syncDisabledStates() {
        const rotInput = this.inputs.get('rotation');
        if (rotInput) {
            rotInput.disabled = Boolean(this.state.randomRotation);
        }
    }

    /**
     * Whether multi-stamp continuous placement mode is currently enabled.
     * @returns {boolean}
     */
    get continuous() {
        return Boolean(this.state.continuous);
    }

    /**
     * Samples scale factor, Y-rotation in radians, and wind opt-in for placing a 3D model.
     * @param {() => number} [rng=Math.random] Optional random generator for deterministic testing.
     * @returns {{scaleFactor: number, rotationY: number, receiveWind: boolean}}
     */
    sampleModelOptions(rng = Math.random) {
        const baseScale = MathUtils.clamp(this.state.scale, 10, 400) / 100;
        const jitter = MathUtils.clamp(this.state.scaleJitter, 0, 80) / 100;
        const factor = jitter > 0 ? baseScale * (1 + (rng() * 2 - 1) * jitter) : baseScale;
        const rotationY = this.state.randomRotation
            ? rng() * Math.PI * 2
            : MathUtils.degToRad(this.state.rotation);
        return {
            scaleFactor: Math.max(0.05, factor),
            rotationY,
            receiveWind: Boolean(this.state.receiveWind)
        };
    }

    /**
     * Returns configured scale, rotation, and billboard overrides for placing a waypoint marker.
     * @returns {{scale: number, rotationY: number, billboard: boolean}}
     */
    readMarkerOptions() {
        return {
            scale: MathUtils.clamp(this.state.markerScale, 20, 300) / 100,
            rotationY: MathUtils.degToRad(this.state.markerRotation),
            billboard: Boolean(this.state.markerBillboard)
        };
    }

    /**
     * Returns configured radius and strength overrides for placing a procedural terrain operation.
     * @returns {{radius: number, strength: number}}
     */
    readTerrainOptions() {
        return {
            radius: this.state.terrainRadius,
            strength: this.state.terrainStrength
        };
    }

}
