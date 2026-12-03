import {Raycaster, Vector2, Vector3} from 'three';
import {Visibility} from '../Viewport/Visibility.js';

/** Places, selects, and drags Modeling objects across the terrain through the canvas. */
export class PlacementControls {
    ray = new Raycaster();
    verticalRay = new Raycaster();
    pointer = new Vector2();
    downDirection = new Vector3(0, -1, 0);
    worldPos = new Vector3();
    localPos = new Vector3();
    probeOrigin = new Vector3();
    visibility = new Visibility();
    dragStart = null;
    /** @type {object | null} */
    drag = null;
    suppressClick = false;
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
        // Capture phase runs before OrbitControls so dragging a marker or GLB model pauses camera orbit.
        this.canvas.addEventListener('pointerdown', this.onPointerDown, {capture: true, signal});
        window.addEventListener('pointermove', this.onPointerMove, {signal});
        window.addEventListener('pointerup', this.onPointerUp, {signal});
        window.addEventListener('pointercancel', this.onPointerUp, {signal});
        this.canvas.addEventListener('click', this.click, {signal});
        signal.addEventListener('abort', () => {
            this.endDrag(false);
            this.finish();
        }, {once: true});
        window.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.drag) {
                event.preventDefault();
                this.endDrag(true);
            } else if (event.key === 'Escape' && this.templateId !== null) {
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
        this.endDrag(false);
        this.templateId = templateId;
        this.orbit.enabled = false;
        this.modeling.setPlacing(true, templateId);
        this.viewport.dataset.placementMode = 'place';
        this.hint.textContent = 'Auf das Gelände klicken, um das Objekt zu platzieren.';
        this.hint.hidden = false;
    }

    /** Clears the active placement or drag tool and restores camera input. */
    finish() {
        this.endDrag(false);
        if (this.templateId === null) {
            return;
        }
        this.templateId = null;
        this.modeling.setPlacing(false);
        this.orbit.enabled = true;
        delete this.viewport.dataset.placementMode;
        this.hint.hidden = true;
    }

    /**
     * Updates the internal raycaster from client coordinates.
     * @param {number} clientX Pointer X in viewport pixels.
     * @param {number} clientY Pointer Y in viewport pixels.
     */
    updateRayFromClient(clientX, clientY) {
        const {left, top, width, height} = this.canvas.getBoundingClientRect();
        this.pointer.set((clientX - left) / width * 2 - 1, 1 - (clientY - top) / height * 2);
        this.trail.scene.updateMatrixWorld(true);
        this.trail.camera.object.updateMatrixWorld();
        this.ray.setFromCamera(this.pointer, this.trail.camera.object);
    }

    /**
     * Samples the vertical terrain surface height directly at a world XZ coordinate.
     * @param {number} x World X coordinate.
     * @param {number} z World Z coordinate.
     * @returns {number | null}
     */
    sampleTerrainY(x, z) {
        const {terrain} = this.trail;
        if (!terrain || !this.visibility.isVisible(terrain)) {
            return null;
        }
        this.probeOrigin.set(x, 5000, z);
        this.verticalRay.set(this.probeOrigin, this.downDirection);
        const hit = this.verticalRay.intersectObject(terrain, false)[0];
        return hit ? hit.point.y : null;
    }

    /**
     * Resolves a draggable waypoint marker or GLB prop directly under the current ray.
     * @returns {{kind: 'marker', markerId: string} | {kind: 'model', model: import('three').Object3D} | null}
     */
    pickDraggableTarget() {
        const {terrain, scatter, props} = this.trail;
        const batches = scatter ? [...scatter.assets.values()].flatMap(({group}) => group.children) : [];
        const candidates = [terrain, ...batches, props].filter((obj) => obj && this.visibility.isVisible(obj));
        const hit = this.ray.intersectObjects(candidates, true)
            .find(({object}) => this.visibility.isVisible(object));
        const marker = this.markers?.pick(this.ray);

        if (marker && marker.distance <= (hit?.distance ?? Infinity)) {
            return {kind: 'marker', markerId: marker.object.userData.markerId};
        }
        if (hit && hit.instanceId === undefined && hit.object !== terrain && props) {
            let model = hit.object;
            while (model.parent && model.parent !== props) {
                model = model.parent;
            }
            if (model.parent === props) {
                return {kind: 'model', model};
            }
        }
        return null;
    }

    /**
     * Captures left-button presses on markers or GLB models so they can be dragged smoothly along the terrain.
     * @param {PointerEvent} event Pointer down event on the WebGL canvas.
     */
    onPointerDown = (event) => {
        this.dragStart = [event.clientX, event.clientY];
        this.suppressClick = false;
        if (event.button !== 0 || !this.modeling.active || this.templateId !== null) {
            return;
        }

        this.updateRayFromClient(event.clientX, event.clientY);
        const target = this.pickDraggableTarget();
        if (!target) {
            return;
        }

        const {terrain} = this.trail;
        const terrainHit = terrain && this.visibility.isVisible(terrain)
            ? this.ray.intersectObject(terrain, false)[0]
            : null;

        let object;
        let record = null;
        let startLocalPosition;
        if (target.kind === 'marker') {
            record = this.modeling.objects.records.get(target.markerId);
            object = this.markers?.getMarkerObject(target.markerId);
            if (!record || !object?.parent) {
                return;
            }
            this.modeling.selectMarker(target.markerId);
            startLocalPosition = [...record.position];
        } else {
            object = target.model;
            if (!object?.parent) {
                return;
            }
            this.modeling.selectModel(object);
            startLocalPosition = object.position.toArray();
        }

        event.stopImmediatePropagation();
        this.orbit.enabled = false;
        this.canvas.setPointerCapture?.(event.pointerId);

        object.updateWorldMatrix(true, false);
        object.getWorldPosition(this.worldPos);
        const groundY = this.sampleTerrainY(this.worldPos.x, this.worldPos.z);
        const elevationOffset = groundY !== null ? this.worldPos.y - groundY : 0;
        const grabOffsetX = terrainHit ? this.worldPos.x - terrainHit.point.x : 0;
        const grabOffsetZ = terrainHit ? this.worldPos.z - terrainHit.point.z : 0;

        this.drag = {
            kind: target.kind,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            moved: false,
            markerId: target.markerId ?? null,
            record,
            model: target.kind === 'model' ? object : null,
            parent: object.parent,
            startLocalPosition,
            grabOffsetX,
            grabOffsetZ,
            elevationOffset
        };
    };

    /**
     * Moves the grabbed marker or GLB model across the terrain surface while the left button is held.
     * @param {PointerEvent} event Pointer move event.
     */
    onPointerMove = (event) => {
        if (!this.drag || event.pointerId !== this.drag.pointerId) {
            return;
        }
        if (!this.drag.moved) {
            if (Math.hypot(event.clientX - this.drag.startX, event.clientY - this.drag.startY) <= 4) {
                return;
            }
            this.drag.moved = true;
            this.viewport.dataset.dragMode = 'move';
        }

        const {terrain} = this.trail;
        if (!terrain || !this.visibility.isVisible(terrain)) {
            return;
        }

        this.updateRayFromClient(event.clientX, event.clientY);
        const hit = this.ray.intersectObject(terrain, false)[0];
        if (!hit) {
            return;
        }

        const targetX = hit.point.x + this.drag.grabOffsetX;
        const targetZ = hit.point.z + this.drag.grabOffsetZ;
        const groundY = this.sampleTerrainY(targetX, targetZ) ?? hit.point.y;
        const targetY = groundY + this.drag.elevationOffset;

        this.drag.parent.updateWorldMatrix(true, false);
        this.localPos.set(targetX, targetY, targetZ);
        this.drag.parent.worldToLocal(this.localPos);

        if (this.drag.kind === 'marker' && this.drag.record) {
            this.drag.record.position[0] = this.localPos.x;
            this.drag.record.position[1] = this.localPos.y;
            this.drag.record.position[2] = this.localPos.z;
            this.modeling.refreshMarkerTransform();
        } else if (this.drag.kind === 'model' && this.drag.model) {
            this.drag.model.position.copy(this.localPos);
            this.modeling.refreshModelTransform();
        }
    };

    /**
     * Finishes an active terrain drag on pointer release or cancel.
     * @param {PointerEvent} event Pointer up or cancel event.
     */
    onPointerUp = (event) => {
        if (!this.drag || event.pointerId !== this.drag.pointerId) {
            return;
        }
        this.endDrag(false);
    };

    /**
     * Ends the current drag session, optionally restoring the original position on Escape.
     * @param {boolean} [revert=false] Whether to restore the pre-drag position.
     */
    endDrag(revert = false) {
        if (!this.drag) {
            return;
        }
        const activeDrag = this.drag;
        this.drag = null;

        try {
            if (this.canvas.hasPointerCapture?.(activeDrag.pointerId)) {
                this.canvas.releasePointerCapture(activeDrag.pointerId);
            }
        } catch {
            // Pointer capture may already have been released by the browser.
        }

        if (revert && activeDrag.moved) {
            if (activeDrag.kind === 'marker' && activeDrag.record) {
                activeDrag.record.position = [...activeDrag.startLocalPosition];
                this.modeling.refreshMarkerTransform();
            } else if (activeDrag.kind === 'model' && activeDrag.model) {
                activeDrag.model.position.fromArray(activeDrag.startLocalPosition);
                this.modeling.refreshModelTransform();
            }
        }

        this.suppressClick = true;
        delete this.viewport.dataset.dragMode;
        if (this.templateId === null) {
            this.orbit.enabled = true;
        }
    }

    /** @param {MouseEvent} event Pointer click in the WebGL viewport. */
    click = (event) => {
        const start = this.dragStart;
        this.dragStart = null;
        if (this.suppressClick) {
            this.suppressClick = false;
            return;
        }
        if (event.button !== 0 || !this.modeling.active
            || (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 5)) {
            return;
        }
        this.updateRayFromClient(event.clientX, event.clientY);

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
