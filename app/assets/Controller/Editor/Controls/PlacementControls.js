import {Raycaster, Vector2} from 'three';
import {Visibility} from '../Viewport/Visibility.js';

/** Places and selects Modeling objects through the canvas. */
export class PlacementControls {
    ray = new Raycaster();
    pointer = new Vector2();
    visibility = new Visibility();
    dragStart = null;
    templateId = null;

    /**
     * @param {object} options Input elements and scene tools.
     * @param {HTMLElement} options.viewport Container for the canvas and mode hint.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} options.trail Scene to edit.
     * @param {import('three/addons/controls/OrbitControls.js').OrbitControls} options.orbit Camera controls.
     * @param {import('../UI/ModelingWorkspace.js').ModelingWorkspace} options.modeling Modeling palette and inspector.
     * @param {import('../Viewport/MarkerWorld.js').MarkerWorld} options.markers Rendered marker objects.
     * @param {AbortSignal} options.signal Removes input listeners when the scene closes.
     */
    constructor({viewport, trail, orbit, modeling, markers, signal}) {
        this.viewport = viewport;
        this.hint = viewport.querySelector('[data-editor-placement-hint]');
        this.trail = trail;
        this.orbit = orbit;
        this.modeling = modeling;
        this.markers = markers;
        this.canvas = trail.renderer.domElement;
        modeling.onRequestPlacement = (templateId) => this.start(templateId);
        modeling.selectionTool.addEventListener('click', () => {
            modeling.addMenu.open = false;
            this.finish();
        }, {signal});
        modeling.templates.addEventListener('click', (event) => {
            const option = event.target.closest('[data-modeling-template]');
            if (option) {
                modeling.addMenu.open = false;
                modeling.addTool.focus();
                this.start(option.dataset.modelingTemplate);
            }
        }, {signal});
        this.canvas.addEventListener('pointerdown', (event) => {
            this.dragStart = [event.clientX, event.clientY];
        }, {signal});
        this.canvas.addEventListener('click', this.click, {signal});
        signal.addEventListener('abort', () => this.finish(), {once: true});
        window.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.templateId !== null) {
                this.finish();
                modeling.addTool.focus();
            }
        }, {signal});
    }

    /**
     * Arms the next viewport click and frees the canvas on small displays.
     * @param {string} templateId Key of the object to place.
     */
    start(templateId) {
        this.templateId = templateId;
        this.orbit.enabled = false;
        this.modeling.setPlacing(true, templateId);
        this.viewport.dataset.placementMode = 'place';
        this.hint.textContent = 'Auf das Gelände klicken, um das Objekt zu platzieren.';
        this.hint.hidden = false;
    }

    /** Clears the active tool and restores camera input. */
    finish() {
        if (this.templateId === null) {
            return;
        }
        this.templateId = null;
        this.modeling.setPlacing(false);
        this.orbit.enabled = true;
        delete this.viewport.dataset.placementMode;
        this.hint.hidden = true;
    }

    /** @param {MouseEvent} event Pointer click in the WebGL viewport. */
    click = (event) => {
        const start = this.dragStart;
        this.dragStart = null;
        if (event.button !== 0 || !this.modeling.active
            || (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 5)) {
            return;
        }
        const {left, top, width, height} = this.canvas.getBoundingClientRect();
        this.pointer.set((event.clientX - left) / width * 2 - 1, 1 - (event.clientY - top) / height * 2);
        this.trail.scene.updateMatrixWorld(true);
        this.trail.camera.object.updateMatrixWorld();
        this.ray.setFromCamera(this.pointer, this.trail.camera.object);

        if (this.templateId === null) {
            this.pick();
        } else {
            this.place(this.templateId);
        }
    };

    /** @param {string} templateId Key of the object to create at the terrain hit. */
    place(templateId) {
        const {terrain, scatter} = this.trail;
        const group = scatter?.assets.get(templateId)?.group;
        if (group && !this.visibility.isVisible(group)) {
            this.hint.textContent = 'Diese Instanzgruppe ist im Layout ausgeblendet.';
            return;
        }
        const hit = terrain && this.visibility.isVisible(terrain) && this.ray.intersectObject(terrain, false)[0];
        if (!hit) {
            this.hint.textContent = 'Hier ist kein sichtbares Gelände für dieses Objekt.';
            return;
        }
        this.finish();
        if (group) {
            const id = scatter.add(templateId, group.worldToLocal(hit.point));
            this.modeling.selectInstance(templateId, id);
        } else if (templateId.startsWith('asset:')) {
            this.modeling.addModel(templateId.slice('asset:'.length), hit.point);
        } else {
            this.modeling.addMarker(templateId, hit.point);
        }
    }

    /** Selects the nearest editable object that is in front of the terrain. */
    pick() {
        const {terrain, scatter, props} = this.trail;
        const batches = scatter ? [...scatter.assets.values()].flatMap(({group}) => group.children) : [];
        const candidates = [terrain, ...batches, props].filter((obj) => obj && this.visibility.isVisible(obj));
        const hit = this.ray.intersectObjects(candidates, true)
            .find(({object}) => this.visibility.isVisible(object));
        const marker = this.markers?.pick(this.ray);
        if (marker && marker.distance <= (hit?.distance ?? Infinity)) {
            this.modeling.selectMarker(marker.object.userData.markerId);
        } else if (hit?.instanceId !== undefined) {
            const id = hit.object.userData.placementIds[hit.instanceId];
            this.modeling.selectInstance(scatter.placements.get(id).asset, id);
        } else if (hit && hit.object !== terrain) {
            let model = hit.object;
            while (model.parent && model.parent !== props) {
                model = model.parent;
            }
            if (model.parent === props) {
                this.modeling.selectModel(model);
            }
        }
    }
}
