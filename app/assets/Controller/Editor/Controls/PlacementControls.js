import {MathUtils} from 'three';
import {TERRAIN_BRUSH_LAYERS} from '../Data/Constants.js';
import {TerrainMaterialCatalog} from '../Terrain/TerrainMaterialCatalog.js';
import {TerrainPicker} from '../Terrain/TerrainPicker.js';
import {BrushInteraction} from './BrushInteraction.js';
import {ObjectDragController} from './ObjectDragController.js';

/**
 * Coordinates Modeling viewport interactions: object/marker placement, selection, hover outlines,
 * terrain dragging, terrain splat painting, live 3D previews, and Shift/Alt + Right-Click sizing.
 */
export class PlacementControls {
    /** @type {{key: string, placementId: string | null, object: import('three').Object3D | null} | null} */
    hovered = null;
    /** @type {number | null} */
    hoverFrame = null;
    /** @type {[number, number] | null} */
    pendingHover = null;
    /** @type {number | null} */
    previewFrame = null;
    /** @type {[number, number] | null} */
    pendingPreview = null;
    /** @type {import('three').Vector3 | null} */
    lastPreviewHit = null;
    dragStart = null;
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
     * @param {import('../Viewport/PlacementPreview.js').PlacementPreview | null} [options.preview=null] Live 3D preview helper.
     * @param {() => void} [options.onHoverChange] Schedules a redraw when hover or preview state changes.
     * @param {() => void} [options.onDragCommit] Records an undo snapshot after a completed drag or paint stroke.
     * @param {() => void} [options.onRequestTerrainMaterial] Redirects to the Terrain PBR material selector when missing.
     * @param {AbortSignal} options.signal Removes input listeners when the scene closes.
     */
    constructor({
        viewport,
        trail,
        orbit,
        modeling,
        markers,
        preview = null,
        onHoverChange = null,
        onDragCommit = null,
        onRequestTerrainMaterial = null,
        signal
    }) {
        this.viewport = viewport;
        this.hint = viewport.querySelector('[data-editor-placement-hint]');
        this.trail = trail;
        this.orbit = orbit;
        this.modeling = modeling;
        this.markers = markers;
        this.preview = preview;
        this.onHoverChange = onHoverChange;
        this.onRequestTerrainMaterial = onRequestTerrainMaterial;
        this.noticeTimer = null;
        this.canvas = trail.renderer.domElement;

        this.picker = new TerrainPicker({canvas: this.canvas, trail, markers});
        this.brushInteraction = new BrushInteraction({
            viewport,
            hint: this.hint,
            canvas: this.canvas,
            trail,
            modeling,
            picker: this.picker,
            capturePointer: (pointerId) => this.capturePointer(pointerId),
            updatePreview: (hitPoint) => this.updatePlacementPreview(hitPoint),
            defaultHintForTemplate: (id) => this.defaultHintForTemplate(id),
            onCommit: onDragCommit
        });
        this.dragController = new ObjectDragController({
            viewport,
            canvas: this.canvas,
            trail,
            orbit,
            modeling,
            picker: this.picker,
            capturePointer: (pointerId) => this.capturePointer(pointerId),
            clearHover: () => this.clearHover(),
            onDragCommit
        });

        signal?.addEventListener('abort', () => this.clearNotice(), {once: true});
        modeling.onRequestPlacement = (templateId) => this.start(templateId);
        modeling.onOptionsChange = () => {
            if (this.templateId?.startsWith('paint:')) {
                const {layer} = this.modeling.optionsBar.readBrushOptions();
                this.templateId = `paint:${layer}`;
            }
            if (this.templateId !== null && this.lastPreviewHit) {
                this.updatePlacementPreview(this.lastPreviewHit);
            }
        };
        modeling.onNavigationModeChange = () => {
            if (modeling.isHandActive) {
                this.clearHover();
                this.clearPreview();
                this.endDrag(false);
                this.brushInteraction.endPaintStroke();
                this.brushInteraction.endBrushAdjust(this.templateId);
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
        modeling.paintTemplates?.addEventListener('click', (event) => {
            const option = event.target.closest('[data-modeling-paint-layer]');
            if (option) {
                modeling.closeAddMenu?.();
                modeling.paintTool?.focus();
                this.start(`paint:${option.dataset.modelingPaintLayer}`);
            }
        }, {signal});

        // Capture phase runs before OrbitControls for object dragging, terrain painting, and Shift/Alt+Right-Click sizing.
        this.canvas.addEventListener('pointerdown', this.onPointerDown, {capture: true, signal});
        this.canvas.addEventListener('pointermove', this.onCanvasPointerMove, {signal});
        this.canvas.addEventListener('pointerleave', () => {
            this.clearHover();
            if (!this.brushInteraction.isActive) {
                this.clearPreview();
            }
        }, {signal});
        this.canvas.addEventListener('contextmenu', this.onContextMenu, {signal});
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
            this.clearPreview();
            this.endDrag(false);
            this.brushInteraction.endPaintStroke();
            this.brushInteraction.endBrushAdjust(this.templateId);
            this.finish();
        }, {once: true});
    }

    /**
     * Exposes the underlying TerrainBrush instance for history revision tracking.
     * @returns {import('../Terrain/TerrainBrush.js').TerrainBrush}
     */
    get terrainBrush() {
        return this.brushInteraction.terrainBrush;
    }

    /**
     * Exposes the active object/marker drag session, if any.
     * @returns {object | null}
     */
    get drag() {
        return this.dragController.drag;
    }

    /**
     * Suppresses the browser context menu while using Shift/Alt + Right-Click brush sizing.
     * @param {MouseEvent} event Contextmenu event on the canvas.
     */
    onContextMenu = (event) => {
        if (this.brushInteraction.brushAdjust
            || (this.brushInteraction.isAdjustModifier(event) && this.templateId !== null)) {
            event.preventDefault();
        }
    };

    /**
     * Checks whether a keyboard event originates from an editable text/form control.
     * @param {EventTarget | null} target Event target element.
     * @returns {boolean}
     */
    isTypingTarget(target) {
        return target instanceof HTMLElement
            && Boolean(target.isContentEditable || target.closest('input, textarea, select, [contenteditable]'));
    }

    /**
     * Handles Escape cancellation, Space-bar Hand navigation, and H/V/B Modeling tool shortcuts.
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
            const isPaint = this.templateId.startsWith('paint:');
            this.finish();
            if (isPaint) {
                (this.modeling.paintTool ?? this.modeling.addTool).focus();
            } else if (isTerrain) {
                (this.modeling.terrainTool ?? this.modeling.addTool).focus();
            } else {
                this.modeling.addTool.focus();
            }
            return;
        }
        if (this.isTypingTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) {
            return;
        }
        if (!this.modeling.active) {
            return;
        }
        if (event.code === 'Space' && !this.drag && !this.brushInteraction.isActive) {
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
        } else if (event.code === 'KeyB') {
            event.preventDefault();
            this.modeling.closeAddMenu?.();
            const {layer} = this.modeling.optionsBar.readBrushOptions();
            this.start(`paint:${layer || 'trail'}`);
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
     * Returns the default instructional status text for the active placement or brush template ID.
     * @param {string} templateId Active tool key.
     * @returns {string}
     */
    defaultHintForTemplate(templateId) {
        if (templateId.startsWith('paint:')) {
            return 'Linksklick + Ziehen zum Malen · Shift/Alt + Rechtsklick: Größe / Härte · Esc zum Beenden';
        }
        if (templateId.startsWith('terrain:')) {
            return 'Auf das Gelände klicken, um die Geländeform zu platzieren · Shift/Alt + Rechtsklick: Radius / Stärke';
        }
        return 'Auf das Gelände klicken, um das Objekt zu platzieren · Shift/Alt + Rechtsklick: Größe';
    }

    /**
     * Clears any interactive hint banner timeout and resets notice styling.
     */
    clearNotice() {
        if (this.noticeTimer !== null) {
            clearTimeout(this.noticeTimer);
            this.noticeTimer = null;
        }
        if (this.hint) {
            this.hint.classList.remove('editor-viewport__hint--action');
        }
    }

    /**
     * Shows an actionable viewport notice when the Terrain Brush is selected on a terrain
     * without an assigned PBR texture template, with a direct link to the Terrain material selector.
     */
    showMissingTerrainMaterialNotice() {
        this.clearNotice();
        if (!this.hint) {
            return;
        }
        const message = document.createElement('span');
        message.textContent = 'Für den Boden-Pinsel zuerst ein PBR-Terrain-Material zuweisen (z. B. „Neutral / Mal-Leinwand“).';

        const actionButton = document.createElement('button');
        actionButton.type = 'button';
        actionButton.className = 'editor-viewport__hint-action';
        actionButton.dataset.editorAction = 'focus-terrain-material';
        actionButton.textContent = 'Terrain-Material wählen →';
        actionButton.addEventListener('click', () => {
            this.clearNotice();
            this.hint.hidden = true;
            this.onRequestTerrainMaterial?.();
        });

        const closeButton = document.createElement('button');
        closeButton.type = 'button';
        closeButton.className = 'editor-viewport__hint-close';
        closeButton.setAttribute('aria-label', 'Hinweis schließen');
        closeButton.textContent = '×';
        closeButton.addEventListener('click', () => {
            this.clearNotice();
            this.hint.hidden = true;
        });

        this.hint.replaceChildren(message, actionButton, closeButton);
        this.hint.classList.add('editor-viewport__hint--action');
        this.hint.hidden = false;
        this.noticeTimer = window.setTimeout(() => {
            this.clearNotice();
            if (this.templateId === null) {
                this.hint.hidden = true;
            }
        }, 8500);
    }

    /**
     * Arms a placement, terrain-sculpt, or terrain-brush tool and frees the canvas on small displays.
     * @param {string} templateId Key of the object, terrain generator, or paint layer.
     */
    start(templateId) {
        this.clearNotice();
        this.clearHover();
        this.clearPreview();
        this.endDrag(false);
        this.brushInteraction.endPaintStroke();
        this.brushInteraction.endBrushAdjust(this.templateId);

        const isTerrain = templateId.startsWith('terrain:');
        const isPaint = templateId.startsWith('paint:');
        if ((isTerrain || isPaint) && !this.trail.terrain) {
            this.finish();
            if (this.hint) {
                this.hint.textContent = 'Diese Szene besitzt kein Terrain (Weltraum / Ohne Terrain).';
                this.hint.hidden = false;
                this.noticeTimer = window.setTimeout(() => {
                    this.clearNotice();
                    if (this.templateId === null) {
                        this.hint.hidden = true;
                    }
                }, 4500);
            }
            return;
        }
        if (isPaint && !TerrainMaterialCatalog.getController(this.trail.terrain)) {
            this.finish();
            this.showMissingTerrainMaterialNotice();
            return;
        }

        this.templateId = templateId;
        this.orbit.enabled = false;
        this.modeling.setPlacing(true, templateId);
        this.viewport.dataset.placementMode = isPaint ? 'paint' : (isTerrain ? 'terrain' : 'place');
        this.hint.textContent = this.defaultHintForTemplate(templateId);
        this.hint.hidden = false;
    }

    /** Clears the active placement, paint, hover, preview, or drag tool and restores camera input. */
    finish() {
        this.clearNotice();
        this.clearHover();
        this.clearPreview();
        this.endDrag(false);
        this.brushInteraction.endPaintStroke();
        this.brushInteraction.endBrushAdjust(null);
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
     * Hides the live 3D placement preview ring/box and cancels any pending preview frame.
     */
    clearPreview() {
        if (this.previewFrame !== null) {
            cancelAnimationFrame(this.previewFrame);
            this.previewFrame = null;
        }
        this.pendingPreview = null;
        this.lastPreviewHit = null;
        if (this.preview?.root.visible) {
            this.preview.hide();
            this.onHoverChange?.();
        }
    }

    /**
     * Updates the live 3D preview (brush ring or bounding box) at a world-space point on the terrain.
     * @param {import('three').Vector3 | null} hitPoint Terrain intersection point.
     */
    updatePlacementPreview(hitPoint) {
        const {terrain} = this.trail;
        if (!this.preview || !hitPoint || !this.templateId || this.modeling.isHandActive) {
            this.clearPreview();
            return;
        }

        this.lastPreviewHit = hitPoint.clone();

        if (this.templateId.startsWith('paint:')) {
            if (!terrain) {
                this.clearPreview();
                return;
            }
            const {layer, radius, hardness} = this.modeling.optionsBar.readBrushOptions();
            const color = TERRAIN_BRUSH_LAYERS.get(layer)?.color ?? '#8ed8f5';
            this.preview.showBrushRing(terrain, hitPoint, {radius, hardness, color});
            this.onHoverChange?.();
            return;
        }

        if (this.templateId.startsWith('terrain:')) {
            if (!terrain) {
                this.clearPreview();
                return;
            }
            const {radius, strength} = this.modeling.optionsBar.readTerrainOptions();
            const color = strength < 0 ? '#79b8ff' : '#f5c06b';
            this.preview.showBrushRing(terrain, hitPoint, {radius, hardness: 55, color});
            this.onHoverChange?.();
            return;
        }

        if (this.templateId.startsWith('asset:')) {
            const assetId = this.templateId.slice('asset:'.length);
            const asset = this.trail.assetCatalog.getAsset(assetId);
            const sourceObject = this.trail.models?.[assetId] ?? null;
            const scale = MathUtils.clamp(this.modeling.optionsBar.state.scale, 10, 400) / 100;
            const rotationY = MathUtils.degToRad(this.modeling.optionsBar.state.rotation || 0);
            this.preview.showPlacementBox(terrain, hitPoint, {
                sourceObject,
                targetHeight: asset?.height ?? null,
                scale,
                rotationY
            });
            this.onHoverChange?.();
            return;
        }

        const markerOpts = this.modeling.optionsBar.readMarkerOptions();
        this.preview.showPlacementBox(terrain, hitPoint, {
            fallbackSize: [0.72, 1.35, 0.25],
            scale: markerOpts.scale,
            rotationY: markerOpts.rotationY
        });
        this.onHoverChange?.();
    }

    /**
     * Routes passive canvas pointer movement to either 3D placement/brush preview or object hover picking.
     * @param {PointerEvent} event Pointer move event on the canvas.
     */
    onCanvasPointerMove = (event) => {
        if (!this.modeling.active || this.modeling.isHandActive || this.drag || this.brushInteraction.isActive) {
            this.clearHover();
            return;
        }
        if (this.templateId !== null) {
            this.clearHover();
            if (event.buttons !== 0) {
                return;
            }
            this.pendingPreview = [event.clientX, event.clientY];
            this.previewFrame ??= requestAnimationFrame(this.flushCanvasPreview);
            return;
        }
        if (event.buttons !== 0) {
            this.clearHover();
            return;
        }
        this.pendingHover = [event.clientX, event.clientY];
        this.hoverFrame ??= requestAnimationFrame(this.flushCanvasHover);
    };

    /**
     * Executes at most one terrain preview raycast per animation frame for the active placement or brush tool.
     */
    flushCanvasPreview = () => {
        this.previewFrame = null;
        const coords = this.pendingPreview;
        this.pendingPreview = null;
        if (!coords || !this.modeling.active || this.modeling.isHandActive
            || this.templateId === null || this.brushInteraction.brushAdjust) {
            return;
        }
        this.picker.updateRayFromClient(coords[0], coords[1], false);
        const hit = this.picker.intersectTerrain();
        if (hit) {
            this.updatePlacementPreview(hit.point);
        } else {
            this.clearPreview();
        }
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

        this.picker.updateRayFromClient(coords[0], coords[1], false);
        const target = this.picker.pickHoverTarget();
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
     * Safely captures a pointer ID on the canvas without throwing on synthetic or detached pointers.
     * @param {number} pointerId Pointer event identifier.
     */
    capturePointer(pointerId) {
        try {
            this.canvas.setPointerCapture?.(pointerId);
        } catch {
            // Synthetic or already-ended pointers cannot be captured.
        }
    }

    /**
     * Dispatches canvas pointer-down events to brush sizing, splat painting, or object dragging.
     * @param {PointerEvent} event Pointer down event on the canvas.
     */
    onPointerDown = (event) => {
        this.dragStart = [event.clientX, event.clientY];
        this.suppressClick = false;
        if (!this.modeling.active || this.modeling.isHandActive) {
            return;
        }
        if (this.brushInteraction.startAdjust(event, this.templateId, this.lastPreviewHit)) {
            return;
        }
        if (this.brushInteraction.startPaint(event, this.templateId)) {
            return;
        }
        if (event.button === 0 && this.templateId === null) {
            this.dragController.startDrag(event);
        }
    };

    /**
     * Dispatches pointer-move events to active brush adjustments, paint strokes, or terrain dragging.
     * @param {PointerEvent} event Window pointer move event.
     */
    onPointerMove = (event) => {
        if (this.brushInteraction.handlePointerMove(event)) {
            return;
        }
        this.dragController.handlePointerMove(event);
    };

    /**
     * Completes active brush adjustments, paint strokes, or object dragging on pointer release/cancel.
     * @param {PointerEvent} event Window pointer up or cancel event.
     */
    onPointerUp = (event) => {
        const brushResult = this.brushInteraction.handlePointerUp(event, this.templateId);
        if (brushResult.handled) {
            if (brushResult.suppressClick) {
                this.suppressClick = true;
            }
            return;
        }
        if (this.drag && event.pointerId === this.drag.pointerId) {
            this.endDrag(false);
        }
    };

    /**
     * Ends an active drag session and updates click suppression.
     * @param {boolean} [revert=false] Whether to restore the pre-drag position.
     */
    endDrag(revert = false) {
        if (this.dragController.endDrag(revert, this.templateId === null)) {
            this.suppressClick = true;
        }
    }

    /** @param {MouseEvent} event Pointer click in the viewport. */
    click = (event) => {
        const start = this.dragStart;
        this.dragStart = null;
        if (this.suppressClick) {
            this.suppressClick = false;
            return;
        }
        if (event.button !== 0 || !this.modeling.active || this.modeling.isHandActive
            || this.templateId?.startsWith('paint:')
            || (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 5)) {
            return;
        }
        this.picker.updateRayFromClient(event.clientX, event.clientY);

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
        if (group && !this.picker.visibility.isVisible(group)) {
            this.hint.textContent = 'Diese Instanzgruppe ist im Layout ausgeblendet.';
            return;
        }
        const hit = this.picker.intersectTerrain();
        if (!hit) {
            this.hint.textContent = 'Hier ist kein sichtbares Gelände für dieses Objekt.';
            return;
        }
        const keepPlacing = Boolean(this.modeling.isContinuousPlacement);
        if (!keepPlacing) {
            this.finish();
        }
        if (templateId.startsWith('terrain:')) {
            if (!terrain) {
                return;
            }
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
        const target = this.picker.pickInteractiveTarget();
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
