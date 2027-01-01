import {ThreeStagePlayer} from './ThreeStagePlayer.js';

/**
 * Custom HTML Web Component `<three-stage src="...">` wrapping {@link ThreeStagePlayer}
 * for zero-boilerplate embedding on static websites, documentation pages, and web apps.
 */
export class ThreeStageElement extends HTMLElement {

    static observedAttributes = ['src', 'scene'];

    /**
     * Registers `<three-stage>` in the browser's CustomElementRegistry if not already defined.
     * @param {string} [tagName='three-stage'] Custom element tag name.
     */
    static register(tagName = 'three-stage') {
        if (typeof window !== 'undefined' && window.customElements && !window.customElements.get(tagName)) {
            window.customElements.define(tagName, ThreeStageElement);
        }
    }

    constructor() {
        super();
        /** @type {ThreeStagePlayer | null} */
        this._player = null;
    }

    /**
     * Returns the underlying ThreeStagePlayer runtime instance.
     * @returns {ThreeStagePlayer | null}
     */
    get player() {
        return this._player;
    }

    /**
     * Reads declarative HTML attributes into ThreeStagePlayer options.
     * @returns {object}
     */
    readOptions() {
        const readNum = (name) => {
            const raw = this.getAttribute(name);
            if (raw === null || raw.trim() === '') {
                return undefined;
            }
            const parsed = Number(raw);
            return Number.isFinite(parsed) ? parsed : undefined;
        };

        const controlsAttr = this.getAttribute('controls');
        let controls = true;
        if (controlsAttr === 'false' || controlsAttr === '0' || controlsAttr === 'none') {
            controls = false;
        } else {
            const minDistance = readNum('min-distance');
            const maxDistance = readNum('max-distance');
            const minPolarAngle = readNum('min-polar-angle');
            const maxPolarAngle = readNum('max-polar-angle');
            const damping = this.getAttribute('damping') === 'true';
            if (minDistance !== undefined || maxDistance !== undefined
                || minPolarAngle !== undefined || maxPolarAngle !== undefined || damping) {
                controls = {
                    ...(minDistance !== undefined ? {minDistance} : {}),
                    ...(maxDistance !== undefined ? {maxDistance} : {}),
                    ...(minPolarAngle !== undefined ? {minPolarAngle} : {}),
                    ...(maxPolarAngle !== undefined ? {maxPolarAngle} : {}),
                    ...(damping ? {damping: true} : {})
                };
            }
        }

        return {
            src: this.getAttribute('src') || undefined,
            scene: this.getAttribute('scene') || null,
            controls,
            interactive: this.getAttribute('interactive') !== 'false',
            forceWebGL: this.getAttribute('force-webgl') === 'true'
        };
    }

    connectedCallback() {
        if (!this.style.display) {
            this.style.display = 'block';
        }
        if (this._player) {
            return;
        }
        this._player = new ThreeStagePlayer(this, this.readOptions());
    }

    attributeChangedCallback(name, oldValue, newValue) {
        if (!this._player || oldValue === newValue) {
            return;
        }
        if (name === 'src' && newValue) {
            void this._player.load(newValue, this.getAttribute('scene') || null).catch((error) => {
                this._player?.emitError(error);
            });
        } else if (name === 'scene' && newValue) {
            void this._player.switchScene(newValue);
        }
    }

    disconnectedCallback() {
        this._player?.dispose();
        this._player = null;
    }

    /**
     * Convenience proxy to switch scenes inside a multi-scene project.
     * @param {string} sceneId Target scene identifier.
     * @returns {Promise<boolean>}
     */
    switchScene(sceneId) {
        return this._player ? this._player.switchScene(sceneId) : Promise.resolve(false);
    }

}
