import {TerrainBrush} from '../Terrain/TerrainBrush.js';
import {TerrainMaterialCatalog} from '../Terrain/TerrainMaterialCatalog.js';

/**
 * Manages batched 3D terrain splat-brush strokes and the cross-platform
 * Shift/Alt + Right-Click drag gesture for continuous brush radius, hardness, and scale adjustment.
 */
export class BrushInteraction {
    terrainBrush = new TerrainBrush();
    /** @type {object | null} */
    paintStroke = null;
    /** @type {object | null} */
    brushAdjust = null;

    /**
     * @param {object} options Interaction collaborators and callbacks.
     * @param {HTMLElement} options.viewport Editor viewport container.
     * @param {HTMLElement | null} options.hint Status hint element.
     * @param {HTMLCanvasElement} options.canvas Active renderer canvas.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} options.trail Active editor scene.
     * @param {import('../UI/ModelingWorkspace.js').ModelingWorkspace} options.modeling Modeling workspace.
     * @param {import('../Terrain/TerrainPicker.js').TerrainPicker} options.picker Terrain raycast picker.
     * @param {(pointerId: number) => void} options.capturePointer Safely captures a pointer ID.
     * @param {(hitPoint: import('three').Vector3) => void} options.updatePreview Updates the 3D brush preview.
     * @param {(templateId: string) => string} options.defaultHintForTemplate Restores tool status hint text.
     * @param {() => void} [options.onCommit] Records undo history after a completed paint stroke.
     */
    constructor({
        viewport,
        hint,
        canvas,
        trail,
        modeling,
        picker,
        capturePointer,
        updatePreview,
        defaultHintForTemplate,
        onCommit = null
    }) {
        this.viewport = viewport;
        this.hint = hint;
        this.canvas = canvas;
        this.trail = trail;
        this.modeling = modeling;
        this.picker = picker;
        this.capturePointer = capturePointer;
        this.updatePreview = updatePreview;
        this.defaultHintForTemplate = defaultHintForTemplate;
        this.onCommit = onCommit;
    }

    /**
     * Returns whether a modifier + right-click gesture is held (Shift+Right-Click works on Linux/macOS/Windows;
     * Alt+Right-Click remains supported for Photoshop muscle memory).
     * @param {MouseEvent | PointerEvent} event Canvas pointer or contextmenu event.
     * @returns {boolean}
     */
    isAdjustModifier(event) {
        return Boolean(event.shiftKey || event.altKey);
    }

    /**
     * Returns whether a paint stroke or brush-adjust drag is currently active.
     * @returns {boolean}
     */
    get isActive() {
        return Boolean(this.paintStroke || this.brushAdjust);
    }

    /**
     * Starts a continuous Shift/Alt + Right-Click drag to resize brush radius/hardness or placement scale.
     * @param {PointerEvent} event Pointer down event.
     * @param {string} templateId Active placement/paint template ID.
     * @param {import('three').Vector3 | null} lastPreviewHit Last known terrain hit as anchor fallback.
     * @returns {boolean} True when the adjustment drag started.
     */
    startAdjust(event, templateId, lastPreviewHit) {
        if (event.button !== 2 || !this.isAdjustModifier(event) || templateId === null) {
            return false;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        this.picker.updateRayFromClient(event.clientX, event.clientY, false);
        const hit = this.picker.intersectTerrain();
        const anchorWorld = (hit?.point ?? lastPreviewHit)?.clone();
        if (!anchorWorld) {
            return true;
        }
        const bar = this.modeling.optionsBar;
        const mode = templateId.startsWith('paint:')
            ? 'paint'
            : (templateId.startsWith('terrain:') ? 'terrain' : (templateId.startsWith('asset:') ? 'model' : 'marker'));
        this.brushAdjust = {
            mode,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            anchorWorld,
            startRadius: mode === 'paint' ? bar.state.brushRadius : bar.state.terrainRadius,
            startHardness: bar.state.brushHardness,
            startStrength: bar.state.terrainStrength,
            startScale: mode === 'marker' ? bar.state.markerScale : bar.state.scale
        };
        this.viewport.dataset.brushAdjusting = 'true';
        this.capturePointer(event.pointerId);
        this.updatePreview(anchorWorld);
        return true;
    }

    /**
     * Starts a continuous left-button terrain splat-painting stroke.
     * @param {PointerEvent} event Pointer down event.
     * @param {string | null} templateId Active template ID.
     * @returns {boolean} True when a paint stroke was handled.
     */
    startPaint(event, templateId) {
        if (event.button !== 0 || !templateId?.startsWith('paint:')) {
            return false;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        const {terrain} = this.trail;
        if (!terrain || !TerrainMaterialCatalog.getController(terrain)) {
            return true;
        }
        this.picker.updateRayFromClient(event.clientX, event.clientY, false);
        const hit = this.picker.intersectTerrain();
        if (!hit) {
            return true;
        }
        const brushOptions = this.modeling.optionsBar.readBrushOptions();
        const changed = this.terrainBrush.stamp(terrain, hit.point, brushOptions);
        this.paintStroke = {
            pointerId: event.pointerId,
            lastWorld: hit.point.clone(),
            changed,
            pendingCoords: [],
            frame: null
        };
        this.capturePointer(event.pointerId);
        this.updatePreview(hit.point);
        return true;
    }

    /**
     * Processes pointer movement during an active brush-size drag or terrain paint stroke.
     * @param {PointerEvent} event Window pointer move event.
     * @returns {boolean} True if this controller consumed the event.
     */
    handlePointerMove(event) {
        if (this.brushAdjust && event.pointerId === this.brushAdjust.pointerId) {
            const dx = event.clientX - this.brushAdjust.startX;
            const dy = event.clientY - this.brushAdjust.startY;
            const bar = this.modeling.optionsBar;

            if (this.brushAdjust.mode === 'paint') {
                const radius = this.brushAdjust.startRadius * Math.pow(2, dx / 140);
                // Photoshop convention: drag UP = softer (lower hardness), drag DOWN = harder (higher hardness).
                const hardness = this.brushAdjust.startHardness + dy * 0.45;
                bar.updateBrushOptions({radius, hardness});
                if (this.hint) {
                    this.hint.textContent = `Radius: ${bar.state.brushRadius.toFixed(1)} m · Härte: ${bar.state.brushHardness} %`;
                }
            } else if (this.brushAdjust.mode === 'terrain') {
                const radius = this.brushAdjust.startRadius * Math.pow(2, dx / 140);
                const strength = this.brushAdjust.startStrength - dy * 0.04;
                bar.updateTerrainOptions({radius, strength});
                if (this.hint) {
                    this.hint.textContent = `Radius: ${bar.state.terrainRadius.toFixed(1)} m · Stärke: ${bar.state.terrainStrength.toFixed(1)}`;
                }
            } else {
                const scale = this.brushAdjust.startScale * Math.pow(2, dx / 180);
                bar.updatePlacementScale(scale);
                const activeScale = this.brushAdjust.mode === 'marker' ? bar.state.markerScale : bar.state.scale;
                if (this.hint) {
                    this.hint.textContent = `Größe: ${activeScale} %`;
                }
            }
            this.updatePreview(this.brushAdjust.anchorWorld);
            return true;
        }

        if (this.paintStroke && event.pointerId === this.paintStroke.pointerId) {
            this.paintStroke.pendingCoords.push([event.clientX, event.clientY]);
            this.paintStroke.frame ??= requestAnimationFrame(this.flushPaintStroke);
            return true;
        }

        return false;
    }

    /**
     * Completes an active brush-size drag or paint stroke on pointer release/cancel.
     * @param {PointerEvent} event Window pointer up or cancel event.
     * @param {string | null} templateId Active placement/paint template ID.
     * @returns {{handled: boolean, suppressClick: boolean}}
     */
    handlePointerUp(event, templateId) {
        if (this.brushAdjust && event.pointerId === this.brushAdjust.pointerId) {
            this.endBrushAdjust(templateId);
            return {handled: true, suppressClick: false};
        }
        if (this.paintStroke && event.pointerId === this.paintStroke.pointerId) {
            this.endPaintStroke();
            return {handled: true, suppressClick: true};
        }
        return {handled: false, suppressClick: false};
    }

    /**
     * Ends an active Shift/Alt + Right-Click brush size/hardness drag.
     * @param {string | null} [templateId=null] Active tool key for restoring hint text.
     */
    endBrushAdjust(templateId = null) {
        if (!this.brushAdjust) {
            return;
        }
        const {pointerId} = this.brushAdjust;
        this.brushAdjust = null;
        try {
            if (this.canvas.hasPointerCapture?.(pointerId)) {
                this.canvas.releasePointerCapture(pointerId);
            }
        } catch {
            // Pointer capture may already have been released.
        }
        delete this.viewport.dataset.brushAdjusting;
        if (templateId !== null && this.hint) {
            this.hint.textContent = this.defaultHintForTemplate(templateId);
        }
    }

    /**
     * Flushes all queued paint pointer samples for the current animation frame with a single
     * batched splat canvas upload and preview ring update.
     */
    flushPaintStroke = () => {
        const stroke = this.paintStroke;
        if (!stroke) {
            return;
        }
        stroke.frame = null;
        const coords = stroke.pendingCoords;
        if (coords.length === 0) {
            return;
        }
        stroke.pendingCoords = [];

        const {terrain} = this.trail;
        if (!terrain) {
            return;
        }
        const points = [stroke.lastWorld];
        let lastX = NaN;
        let lastY = NaN;
        for (let i = 0; i < coords.length; i++) {
            const [cx, cy] = coords[i];
            if (cx === lastX && cy === lastY) {
                continue;
            }
            lastX = cx;
            lastY = cy;
            this.picker.updateRayFromClient(cx, cy, false);
            const hit = this.picker.intersectTerrain();
            if (hit) {
                points.push(hit.point);
            }
        }
        if (points.length < 2) {
            return;
        }
        const brushOptions = this.modeling.optionsBar.readBrushOptions();
        if (this.terrainBrush.paintPolyline(terrain, points, brushOptions)) {
            stroke.changed = true;
        }
        const lastHit = points[points.length - 1];
        stroke.lastWorld.copy(lastHit);
        this.updatePreview(lastHit);
    };

    /**
     * Ends an active terrain paint stroke and records an undo snapshot if splat pixels changed.
     */
    endPaintStroke() {
        if (!this.paintStroke) {
            return;
        }
        if (this.paintStroke.frame !== null) {
            cancelAnimationFrame(this.paintStroke.frame);
            this.paintStroke.frame = null;
        }
        if (this.paintStroke.pendingCoords.length > 0) {
            this.flushPaintStroke();
        }
        const {pointerId, changed} = this.paintStroke;
        this.paintStroke = null;
        try {
            if (this.canvas.hasPointerCapture?.(pointerId)) {
                this.canvas.releasePointerCapture(pointerId);
            }
        } catch {
            // Pointer capture may already have been released.
        }
        if (changed && this.trail.terrain) {
            this.terrainBrush.captureRevision(this.trail.terrain);
            this.onCommit?.();
        }
    }

}
