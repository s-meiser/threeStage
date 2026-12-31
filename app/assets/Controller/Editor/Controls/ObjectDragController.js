import {Vector3} from 'three';

/**
 * Handles left-button dragging of unlocked markers and GLB models across the live terrain surface,
 * preserving elevation offsets and supporting Escape cancellation.
 */
export class ObjectDragController {
    worldPos = new Vector3();
    localPos = new Vector3();
    /** @type {object | null} */
    drag = null;

    /**
     * @param {object} options Drag collaborators and callbacks.
     * @param {HTMLElement} options.viewport Editor viewport container.
     * @param {HTMLCanvasElement} options.canvas Active renderer canvas.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} options.trail Active editor scene.
     * @param {import('three/addons/controls/OrbitControls.js').OrbitControls} options.orbit Camera orbit controls.
     * @param {import('../UI/ModelingWorkspace.js').ModelingWorkspace} options.modeling Modeling workspace.
     * @param {import('../Terrain/TerrainPicker.js').TerrainPicker} options.picker Terrain raycast picker.
     * @param {(pointerId: number) => void} options.capturePointer Safely captures a pointer ID.
     * @param {() => void} options.clearHover Clears active viewport hover highlight.
     * @param {() => void} [options.onDragCommit] Records an undo snapshot after a completed drag.
     */
    constructor({
        viewport,
        canvas,
        trail,
        orbit,
        modeling,
        picker,
        capturePointer,
        clearHover,
        onDragCommit = null
    }) {
        this.viewport = viewport;
        this.canvas = canvas;
        this.trail = trail;
        this.orbit = orbit;
        this.modeling = modeling;
        this.picker = picker;
        this.capturePointer = capturePointer;
        this.clearHover = clearHover;
        this.onDragCommit = onDragCommit;
    }

    /**
     * Attempts to begin dragging an unlocked marker or placed GLB model on left pointer down.
     * @param {PointerEvent} event Pointer down event on the canvas.
     * @returns {boolean} True when a drag session was initiated.
     */
    startDrag(event) {
        this.picker.updateRayFromClient(event.clientX, event.clientY);
        const target = this.picker.pickInteractiveTarget();
        if (!target || target.kind === 'instance') {
            return false;
        }

        const terrainHit = this.picker.intersectTerrain();

        let object;
        let record = null;
        let startLocalPosition;
        if (target.kind === 'marker') {
            record = this.modeling.objects.records.get(target.markerId);
            object = target.object;
            if (!record || !object?.parent) {
                return false;
            }
            this.modeling.selectMarker(target.markerId);
            startLocalPosition = [...record.position];
        } else {
            object = target.model;
            if (!object?.parent) {
                return false;
            }
            this.modeling.selectModel(object);
            startLocalPosition = object.position.toArray();
        }

        this.clearHover();
        event.stopImmediatePropagation();
        this.orbit.enabled = false;
        this.capturePointer(event.pointerId);

        object.updateWorldMatrix(true, false);
        object.getWorldPosition(this.worldPos);
        const groundY = this.picker.sampleTerrainY(this.worldPos.x, this.worldPos.z);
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
        return true;
    }

    /**
     * Moves the dragged marker or GLB model along the terrain heightfield on pointer movement.
     * @param {PointerEvent} event Window pointer move event.
     * @returns {boolean} True when the event belonged to the active drag session.
     */
    handlePointerMove(event) {
        if (!this.drag || event.pointerId !== this.drag.pointerId) {
            return false;
        }
        if (!this.drag.moved) {
            if (Math.hypot(event.clientX - this.drag.startX, event.clientY - this.drag.startY) <= 4) {
                return true;
            }
            this.drag.moved = true;
            this.viewport.dataset.dragMode = 'move';
        }

        const {terrain} = this.trail;
        if (!terrain || !this.picker.visibility.isVisible(terrain)) {
            return true;
        }

        this.picker.updateRayFromClient(event.clientX, event.clientY, false);
        const hit = this.picker.intersectTerrain();
        if (!hit) {
            return true;
        }

        const targetX = hit.point.x + this.drag.grabOffsetX;
        const targetZ = hit.point.z + this.drag.grabOffsetZ;
        const groundY = this.picker.sampleTerrainY(targetX, targetZ) ?? hit.point.y;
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
        return true;
    }

    /**
     * Ends the current drag session, optionally restoring the pre-drag position on Escape.
     * @param {boolean} [revert=false] Whether to restore the original position.
     * @param {boolean} [restoreOrbit=true] Whether OrbitControls should be re-enabled.
     * @returns {boolean} True when an active drag session was ended.
     */
    endDrag(revert = false, restoreOrbit = true) {
        if (!this.drag) {
            return false;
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

        delete this.viewport.dataset.dragMode;
        if (restoreOrbit) {
            this.orbit.enabled = true;
        }
        return true;
    }

}
