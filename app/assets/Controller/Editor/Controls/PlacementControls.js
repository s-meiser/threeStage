import {Box3, Raycaster, Vector2, Vector3} from 'three';
import {Visibility} from '../Viewport/Visibility.js';

const HOVER_EXACT_TRIANGLE_LIMIT = 6000;

/** Places, selects, hovers, and drags Modeling objects across the terrain through the canvas. */
export class PlacementControls {
    ray = new Raycaster();
    verticalRay = new Raycaster();
    pointer = new Vector2();
    downDirection = new Vector3(0, -1, 0);
    worldPos = new Vector3();
    localPos = new Vector3();
    probeOrigin = new Vector3();
    hoverBox = new Box3();
    meshBox = new Box3();
    hoverPoint = new Vector3();
    visibility = new Visibility();
    dragStart = null;
    /** @type {object | null} */
    drag = null;
    /** @type {{key: string, placementId: string | null, object: import('three').Object3D | null} | null} */
    hovered = null;
    /** @type {number | null} */
    hoverFrame = null;
    /** @type {[number, number] | null} */
    pendingHover = null;
    suppressClick = false;
    templateId = null;
    spaceHeld = false;

    /**
     * @param {object} options Input elements and scene tools.
     * @param {HTMLElement} options.viewport Container for the canvas and mode hint.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} options.trail Scene to edit.
     * @param {import('three/addons/controls/OrbitControls.js').OrbitControls} options.orbit Camera controls.
     * @param {import('../UI/ModelingWorkspace.js').ModelingWorkspace} options.modeling Modeling palette and inspector.
     * @param {import('../World/MarkerWorld.js').MarkerWorld} options.markers Rendered marker objects.
     * @param {() => void} [options.onHoverChange] Schedules a redraw when the hovered object changes.
     * @param {() => void} [options.onDragCommit] Records an undo snapshot after a completed drag move.
     * @param {AbortSignal} options.signal Removes input listeners when the scene closes.
     */
    constructor({viewport, trail, orbit, modeling, markers, onHoverChange = null, onDragCommit = null, signal}) {
        this.viewport = viewport;
        this.hint = viewport.querySelector('[data-editor-placement-hint]');
        this.trail = trail;
        this.orbit = orbit;
        this.modeling = modeling;
        this.markers = markers;
        this.onHoverChange = onHoverChange;
        this.onDragCommit = onDragCommit;
        this.canvas = trail.renderer.domElement;
        modeling.onRequestPlacement = (templateId) => this.start(templateId);
        modeling.onNavigationModeChange = () => {
            if (modeling.isHandActive) {
                this.clearHover();
                this.endDrag(false);
                this.orbit.enabled = true;
            } else if (this.templateId !== null) {
                this.orbit.enabled = false;
            }
        };
        modeling.selectionTool.addEventListener('click', () => {
            modeling.closeAddMenu?.();
            this.finish();
        }, {signal});
        modeling.templates.addEventListener('click', (event) => {
            const option = event.target.closest('[data-modeling-template]');
            if (option) {
                modeling.closeAddMenu?.();
                modeling.addTool.focus();
                this.start(option.dataset.modelingTemplate);
            }
        }, {signal});
        modeling.terrainTemplates?.addEventListener('click', (event) => {
            const option = event.target.closest('[data-modeling-terrain-template]');
            if (option) {
                modeling.closeAddMenu?.();
                modeling.terrainTool?.focus();
                this.start(`terrain:${option.dataset.modelingTerrainTemplate}`);
            }
        }, {signal});
        // Capture phase runs before OrbitControls so dragging an unlocked marker or GLB model pauses camera orbit.
        this.canvas.addEventListener('pointerdown', this.onPointerDown, {capture: true, signal});
        this.canvas.addEventListener('pointermove', this.onCanvasHover, {signal});
        this.canvas.addEventListener('pointerleave', () => this.clearHover(), {signal});
        window.addEventListener('pointermove', this.onPointerMove, {signal});
        window.addEventListener('pointerup', this.onPointerUp, {signal});
        window.addEventListener('pointercancel', this.onPointerUp, {signal});
        this.canvas.addEventListener('click', this.click, {signal});
        window.addEventListener('keydown', this.onKeyDown, {signal});
        window.addEventListener('keyup', this.onKeyUp, {signal});
        window.addEventListener('blur', this.releaseSpaceHand, {signal});
        document.addEventListener('visibilitychange', this.releaseSpaceHand, {signal});
        signal.addEventListener('abort', () => {
            this.releaseSpaceHand();
            this.clearHover();
            this.endDrag(false);
            this.finish();
        }, {once: true});
    }

    /**
     * Checks whether a keyboard event originates from an editable text/form control or open modal dialog.
     * @param {EventTarget | null} target Event target element.
     * @returns {boolean}
     */
    isTypingTarget(target) {
        return target instanceof HTMLElement
            && Boolean(target.isContentEditable || target.closest('input, textarea, select, [contenteditable]'));
    }

    /**
     * Handles Escape cancellation, temporary Space-bar Hand navigation, and H/V Modeling tool shortcuts.
     * @param {KeyboardEvent} event Window keydown event.
     */
    onKeyDown = (event) => {
        if (event.key === 'Escape' && this.drag) {
            event.preventDefault();
            this.endDrag(true);
            return;
        }
        if (event.key === 'Escape' && this.templateId !== null) {
            const isTerrain = this.templateId.startsWith('terrain:');
            this.finish();
            (isTerrain ? (this.modeling.terrainTool ?? this.modeling.addTool) : this.modeling.addTool).focus();
            return;
        }
        if (this.isTypingTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) {
            return;
        }
        if (!this.modeling.active) {
            return;
        }
        if (event.code === 'Space' && !this.drag) {
            if (event.target instanceof HTMLElement && event.target.closest('dialog[open], .editor-menu-bar')) {
                return;
            }
            event.preventDefault();
            if (!this.spaceHeld) {
                this.spaceHeld = true;
                this.modeling.setSpaceHandActive(true);
            }
            return;
        }
        if (event.repeat) {
            return;
        }
        if (event.code === 'KeyH') {
            event.preventDefault();
            this.modeling.closeAddMenu?.();
            this.finish();
            this.modeling.setHandMode(true);
        } else if (event.code === 'KeyV') {
            event.preventDefault();
            this.modeling.closeAddMenu?.();
            this.modeling.setHandMode(false);
            this.finish();
        }
    };

    /**
     * Ends temporary Space-bar Hand navigation on key release.
     * @param {KeyboardEvent} event Window keyup event.
     */
    onKeyUp = (event) => {
        if (event.code === 'Space') {
            this.releaseSpaceHand();
        }
    };

    /**
     * Clears temporary Space-bar Hand mode (also invoked on window blur or tab switch).
     */
    releaseSpaceHand = () => {
        if (!this.spaceHeld) {
            return;
        }
        this.spaceHeld = false;
        this.modeling.setSpaceHandActive(false);
    };

    /**
     * Arms the next viewport click and frees the canvas on small displays.
     * @param {string} templateId Key of the object to place.
     */
    start(templateId) {
        this.clearHover();
        this.endDrag(false);
        this.templateId = templateId;
        this.orbit.enabled = false;
        this.modeling.setPlacing(true, templateId);
        const isTerrain = templateId.startsWith('terrain:');
        this.viewport.dataset.placementMode = isTerrain ? 'terrain' : 'place';
        this.hint.textContent = isTerrain
            ? 'Auf das Gelände klicken, um die Geländeform zu platzieren.'
            : 'Auf das Gelände klicken, um das Objekt zu platzieren.';
        this.hint.hidden = false;
    }

    /** Clears the active placement, hover, or drag tool and restores camera input. */
    finish() {
        this.clearHover();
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
     * Clears the current hover highlight, pending hover frame, and cursor state.
     */
    clearHover() {
        if (this.hoverFrame !== null) {
            cancelAnimationFrame(this.hoverFrame);
            this.hoverFrame = null;
        }
        this.pendingHover = null;
        if (!this.hovered) {
            return;
        }
        this.hovered = null;
        delete this.viewport.dataset.hoverTarget;
        this.onHoverChange?.();
    }

    /**
     * Updates the internal raycaster from client coordinates.
     * @param {number} clientX Pointer X in viewport pixels.
     * @param {number} clientY Pointer Y in viewport pixels.
     * @param {boolean} [updateSceneMatrices=true] Whether to refresh the full scene graph world matrices.
     */
    updateRayFromClient(clientX, clientY, updateSceneMatrices = true) {
        const {left, top, width, height} = this.canvas.getBoundingClientRect();
        this.pointer.set((clientX - left) / width * 2 - 1, 1 - (clientY - top) / height * 2);
        if (updateSceneMatrices) {
            this.trail.scene.updateMatrixWorld(true);
        }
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
     * Resolves the nearest visible, unlocked Modeling target (marker, scatter instance, or GLB model) under the ray.
     * @returns {{kind: 'marker', markerId: string, object: import('three').Object3D}
     * | {kind: 'instance', assetId: string, placementId: string}
     * | {kind: 'model', model: import('three').Object3D}
     * | null}
     */
    pickInteractiveTarget() {
        const {terrain, scatter, props} = this.trail;
        const batches = scatter ? [...scatter.assets.values()].flatMap(({group}) => group.children) : [];
        const candidates = [terrain, ...batches, props].filter((obj) => obj && this.visibility.isVisible(obj));
        const hit = this.ray.intersectObjects(candidates, true)
            .find(({object}) => this.visibility.isVisible(object));
        const marker = this.markers?.pick(this.ray);

        if (marker && marker.distance <= (hit?.distance ?? Infinity)) {
            const {markerId} = marker.object.userData;
            const object = this.markers.getMarkerObject(markerId);
            if (object && !this.visibility.isLocked(object)) {
                return {kind: 'marker', markerId, object};
            }
        }
        if (hit?.instanceId !== undefined && !this.visibility.isLocked(hit.object)) {
            const placementId = hit.object.userData.placementIds[hit.instanceId];
            const assetId = scatter?.placements.get(placementId)?.asset;
            if (assetId) {
                return {kind: 'instance', assetId, placementId};
            }
        }
        if (hit && hit.instanceId === undefined && hit.object !== terrain && props) {
            let model = hit.object;
            while (model.parent && model.parent !== props) {
                model = model.parent;
            }
            if (model.parent === props && !this.visibility.isLocked(model)) {
                return {kind: 'model', model};
            }
        }
        return null;
    }

    /**
     * Fast bounding-box-accelerated hover picking over unlocked markers and placed models.
     * Avoids brute-force CPU triangle raycasting against terrain (96k+ tris) and thousands of scatter grass blades.
     * @returns {{kind: 'marker', markerId: string, object: import('three').Object3D}
     * | {kind: 'model', model: import('three').Object3D}
     * | null}
     */
    pickHoverTarget() {
        let best = null;
        let bestDistance = Infinity;

        const marker = this.markers?.pick(this.ray);
        if (marker) {
            const {markerId} = marker.object.userData;
            const object = this.markers.getMarkerObject(markerId);
            if (object && !this.visibility.isLocked(object)) {
                best = {kind: 'marker', markerId, object};
                bestDistance = marker.distance;
            }
        }

        const {props} = this.trail;
        if (!props || !this.visibility.isVisible(props)) {
            return best;
        }

        const rayOrigin = this.ray.ray.origin;
        for (const model of props.children) {
            if (!this.visibility.isVisible(model) || this.visibility.isLocked(model)) {
                continue;
            }
            this.hoverBox.makeEmpty();
            let triangleCount = 0;
            model.traverse((child) => {
                if (!child.isMesh || !child.visible || child.userData.isEditorHelper || child.userData.excludeFromBounds) {
                    return;
                }
                const {geometry} = child;
                if (!geometry.boundingBox) {
                    geometry.computeBoundingBox();
                }
                this.meshBox.copy(geometry.boundingBox).applyMatrix4(child.matrixWorld);
                this.hoverBox.union(this.meshBox);
                const count = geometry.index ? geometry.index.count : (geometry.attributes.position?.count ?? 0);
                triangleCount += count / 3;
            });

            if (this.hoverBox.isEmpty()) {
                continue;
            }
            const boxHit = this.ray.ray.intersectBox(this.hoverBox, this.hoverPoint);
            if (!boxHit) {
                continue;
            }
            const boxDistance = rayOrigin.distanceTo(boxHit);
            if (boxDistance >= bestDistance) {
                continue;
            }

            if (triangleCount > HOVER_EXACT_TRIANGLE_LIMIT) {
                best = {kind: 'model', model};
                bestDistance = boxDistance;
                continue;
            }

            const meshHit = this.ray.intersectObject(model, true)
                .find(({object}) => this.visibility.isVisible(object));
            if (meshHit && meshHit.distance < bestDistance) {
                best = {kind: 'model', model};
                bestDistance = meshHit.distance;
            }
        }

        return best;
    }

    /**
     * Queues a frame-coalesced hover check when moving the pointer over unlocked Modeling objects.
     * @param {PointerEvent} event Pointer move event on the canvas.
     */
    onCanvasHover = (event) => {
        if (!this.modeling.active || this.modeling.isHandActive || this.drag || this.templateId !== null || event.buttons !== 0) {
            this.clearHover();
            return;
        }
        this.pendingHover = [event.clientX, event.clientY];
        this.hoverFrame ??= requestAnimationFrame(this.flushCanvasHover);
    };

    /**
     * Executes at most one hover pick per animation frame for the latest pointer coordinates.
     */
    flushCanvasHover = () => {
        this.hoverFrame = null;
        const coords = this.pendingHover;
        this.pendingHover = null;
        if (!coords || !this.modeling.active || this.modeling.isHandActive || this.drag || this.templateId !== null) {
            this.clearHover();
            return;
        }

        this.updateRayFromClient(coords[0], coords[1], false);
        const target = this.pickHoverTarget();
        if (!target) {
            this.clearHover();
            return;
        }

        let next = null;
        if (target.kind === 'marker' && target.markerId !== this.modeling.selectedMarkerId) {
            next = {key: `marker:${target.markerId}`, placementId: null, object: target.object};
        } else if (target.kind === 'model' && target.model !== this.modeling.selectedModel) {
            next = {key: `model:${target.model.id}`, placementId: null, object: target.model};
        }

        if (!next) {
            this.clearHover();
            return;
        }
        if (this.hovered?.key === next.key) {
            return;
        }
        this.hovered = next;
        this.viewport.dataset.hoverTarget = 'true';
        this.onHoverChange?.();
    };

    /**
     * Captures left-button presses on unlocked markers or GLB models so they can be dragged smoothly along the terrain.
     * @param {PointerEvent} event Pointer down event on the WebGL canvas.
     */
    onPointerDown = (event) => {
        this.dragStart = [event.clientX, event.clientY];
        this.suppressClick = false;
        if (event.button !== 0 || !this.modeling.active || this.modeling.isHandActive || this.templateId !== null) {
            return;
        }

        this.updateRayFromClient(event.clientX, event.clientY);
        const target = this.pickInteractiveTarget();
        if (!target || target.kind === 'instance') {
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
            object = target.object;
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

        this.clearHover();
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
        } else if (!revert && activeDrag.moved) {
            this.onDragCommit?.();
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
        if (event.button !== 0 || !this.modeling.active || this.modeling.isHandActive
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
        const keepPlacing = Boolean(this.modeling.isContinuousPlacement);
        if (!keepPlacing) {
            this.finish();
        }
        if (templateId.startsWith('terrain:')) {
            const localPoint = terrain.worldToLocal(hit.point.clone());
            this.modeling.addTerrainOperation(templateId.slice('terrain:'.length), localPoint);
        } else if (group) {
            const id = scatter.add(templateId, group.worldToLocal(hit.point));
            this.modeling.selectInstance(templateId, id);
        } else if (templateId.startsWith('asset:')) {
            this.modeling.addModel(templateId.slice('asset:'.length), hit.point);
        } else {
            this.modeling.addMarker(templateId, hit.point);
        }
        if (keepPlacing) {
            this.hint.textContent = 'Mehrfach aktiv – weiter klicken oder Esc zum Beenden.';
            this.hint.hidden = false;
        }
    }

    /** Selects the nearest unlocked editable object that is in front of the terrain. */
    pick() {
        const target = this.pickInteractiveTarget();
        if (!target) {
            return;
        }
        this.clearHover();
        if (target.kind === 'marker') {
            this.modeling.selectMarker(target.markerId);
        } else if (target.kind === 'instance') {
            this.modeling.selectInstance(target.assetId, target.placementId);
        } else if (target.kind === 'model') {
            this.modeling.selectModel(target.model);
        }
    }
}
