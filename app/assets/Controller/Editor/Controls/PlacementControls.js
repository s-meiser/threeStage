import {Box3, MathUtils, Raycaster, Vector2, Vector3} from 'three';
import {TERRAIN_BRUSH_LAYERS} from '../Data/Constants.js';
import {TerrainBrush} from '../Terrain/TerrainBrush.js';
import {TerrainMaterialCatalog} from '../Terrain/TerrainMaterialCatalog.js';
import {Visibility} from '../Viewport/Visibility.js';

const HOVER_EXACT_TRIANGLE_LIMIT = 6000;

/**
 * Places, selects, hovers, drags, and paints Modeling objects & terrain layers through the canvas.
 * Includes live 3D brush ring / bounding-box previews and Photoshop-style Alt + Right-Click drag
 * for continuous brush radius & hardness (or object scale) adjustment.
 */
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
    terrainBrush = new TerrainBrush();
    dragStart = null;
    /** @type {object | null} */
    drag = null;
    /** @type {object | null} */
    paintStroke = null;
    /** @type {object | null} */
    brushAdjust = null;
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
    /** @type {Vector3 | null} */
    lastPreviewHit = null;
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
        this.onDragCommit = onDragCommit;
        this.onRequestTerrainMaterial = onRequestTerrainMaterial;
        this.noticeTimer = null;
        this.canvas = trail.renderer.domElement;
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
                this.endPaintStroke();
                this.endBrushAdjust();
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

        // Capture phase runs before OrbitControls for object dragging, terrain painting, and Alt+Right-Click brush sizing.
        this.canvas.addEventListener('pointerdown', this.onPointerDown, {capture: true, signal});
        this.canvas.addEventListener('pointermove', this.onCanvasPointerMove, {signal});
        this.canvas.addEventListener('pointerleave', () => {
            this.clearHover();
            if (!this.brushAdjust && !this.paintStroke) {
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
            this.endPaintStroke();
            this.endBrushAdjust();
            this.finish();
        }, {once: true});
    }

    /**
     * Suppresses the browser context menu while using Photoshop-style Alt + Right-Click brush sizing.
     * @param {MouseEvent} event Contextmenu event on the canvas.
     */
    onContextMenu = (event) => {
        if (this.brushAdjust || (event.altKey && this.templateId !== null)) {
            event.preventDefault();
        }
    };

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
        if (event.code === 'Space' && !this.drag && !this.paintStroke && !this.brushAdjust) {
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
            return 'Linksklick + Ziehen zum Malen · Alt + Rechtsklick: Größe / Härte · Esc zum Beenden';
        }
        if (templateId.startsWith('terrain:')) {
            return 'Auf das Gelände klicken, um die Geländeform zu platzieren · Alt + Rechtsklick: Radius / Stärke';
        }
        return 'Auf das Gelände klicken, um das Objekt zu platzieren · Alt + Rechtsklick: Größe';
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
     * Requires an active PBR terrain material before arming the brush instead of overwriting flat terrain silently.
     * @param {string} templateId Key of the object, terrain generator, or paint layer.
     */
    start(templateId) {
        this.clearNotice();
        this.clearHover();
        this.clearPreview();
        this.endDrag(false);
        this.endPaintStroke();
        this.endBrushAdjust();

        const isTerrain = templateId.startsWith('terrain:');
        const isPaint = templateId.startsWith('paint:');
        if (isPaint && (!this.trail.terrain || !TerrainMaterialCatalog.getController(this.trail.terrain))) {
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
        this.endPaintStroke();
        this.endBrushAdjust();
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
     * @param {Vector3 | null} hitPoint Terrain intersection point.
     */
    updatePlacementPreview(hitPoint) {
        const {terrain} = this.trail;
        if (!this.preview || !terrain || !hitPoint || !this.templateId || this.modeling.isHandActive) {
            this.clearPreview();
            return;
        }

        this.lastPreviewHit = hitPoint.clone();

        if (this.templateId.startsWith('paint:')) {
            const {layer, radius, hardness} = this.modeling.optionsBar.readBrushOptions();
            const color = TERRAIN_BRUSH_LAYERS.get(layer)?.color ?? '#8ed8f5';
            this.preview.showBrushRing(terrain, hitPoint, {radius, hardness, color});
            this.onHoverChange?.();
            return;
        }

        if (this.templateId.startsWith('terrain:')) {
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
     * Intersects the current ray directly with the visible terrain mesh.
     * @returns {import('three').Intersection | null}
     */
    intersectTerrain() {
        const {terrain} = this.trail;
        if (!terrain || !this.visibility.isVisible(terrain)) {
            return null;
        }
        return this.ray.intersectObject(terrain, false)[0] ?? null;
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
     * Routes passive canvas pointer movement to either 3D placement/brush preview or object hover picking.
     * @param {PointerEvent} event Pointer move event on the canvas.
     */
    onCanvasPointerMove = (event) => {
        if (!this.modeling.active || this.modeling.isHandActive || this.drag || this.paintStroke || this.brushAdjust) {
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
        if (!coords || !this.modeling.active || this.modeling.isHandActive || this.templateId === null || this.brushAdjust) {
            return;
        }
        this.updateRayFromClient(coords[0], coords[1], false);
        const hit = this.intersectTerrain();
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
     * Handles Photoshop-style Alt + Right-Click brush resizing, continuous terrain splat painting,
     * and left-button dragging of unlocked markers or GLB models.
     * @param {PointerEvent} event Pointer down event on the canvas.
     */
    onPointerDown = (event) => {
        this.dragStart = [event.clientX, event.clientY];
        this.suppressClick = false;
        if (!this.modeling.active || this.modeling.isHandActive) {
            return;
        }

        // 1. Photoshop-style Alt + Right-Click drag: Left/Right = Size/Radius, Up/Down = Hardness/Strength
        if (event.button === 2 && event.altKey && this.templateId !== null) {
            event.preventDefault();
            event.stopImmediatePropagation();
            this.updateRayFromClient(event.clientX, event.clientY, false);
            const hit = this.intersectTerrain();
            const anchorWorld = (hit?.point ?? this.lastPreviewHit)?.clone();
            if (!anchorWorld) {
                return;
            }
            const bar = this.modeling.optionsBar;
            const mode = this.templateId.startsWith('paint:')
                ? 'paint'
                : (this.templateId.startsWith('terrain:') ? 'terrain' : (this.templateId.startsWith('asset:') ? 'model' : 'marker'));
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
            this.updatePlacementPreview(anchorWorld);
            return;
        }

        // 2. Continuous terrain splat painting with left click
        if (event.button === 0 && this.templateId?.startsWith('paint:')) {
            event.preventDefault();
            event.stopImmediatePropagation();
            const {terrain} = this.trail;
            if (!terrain || !TerrainMaterialCatalog.getController(terrain)) {
                return;
            }
            this.updateRayFromClient(event.clientX, event.clientY, false);
            const hit = this.intersectTerrain();
            if (!hit) {
                return;
            }
            const brushOptions = this.modeling.optionsBar.readBrushOptions();
            const changed = this.terrainBrush.stamp(terrain, hit.point, brushOptions);
            this.paintStroke = {
                pointerId: event.pointerId,
                lastWorld: hit.point.clone(),
                changed
            };
            this.capturePointer(event.pointerId);
            this.updatePlacementPreview(hit.point);
            return;
        }

        // 3. Drag unlocked markers or GLB models when in Select mode
        if (event.button !== 0 || this.templateId !== null) {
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
        this.capturePointer(event.pointerId);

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
     * Handles live Alt + Right-Click brush sizing, active terrain painting strokes, and object terrain dragging.
     * @param {PointerEvent} event Pointer move event.
     */
    onPointerMove = (event) => {
        if (this.brushAdjust && event.pointerId === this.brushAdjust.pointerId) {
            const dx = event.clientX - this.brushAdjust.startX;
            const dy = event.clientY - this.brushAdjust.startY;
            const bar = this.modeling.optionsBar;

            if (this.brushAdjust.mode === 'paint') {
                const radius = this.brushAdjust.startRadius * Math.pow(2, dx / 140);
                // Photoshop convention: drag UP = softer (lower hardness), drag DOWN = harder (higher hardness).
                const hardness = this.brushAdjust.startHardness + dy * 0.45;
                bar.updateBrushOptions({radius, hardness});
                this.hint.textContent = `Radius: ${bar.state.brushRadius.toFixed(1)} m · Härte: ${bar.state.brushHardness} %`;
            } else if (this.brushAdjust.mode === 'terrain') {
                const radius = this.brushAdjust.startRadius * Math.pow(2, dx / 140);
                const strength = this.brushAdjust.startStrength - dy * 0.04;
                bar.updateTerrainOptions({radius, strength});
                this.hint.textContent = `Radius: ${bar.state.terrainRadius.toFixed(1)} m · Stärke: ${bar.state.terrainStrength.toFixed(1)}`;
            } else {
                const scale = this.brushAdjust.startScale * Math.pow(2, dx / 180);
                bar.updatePlacementScale(scale);
                const activeScale = this.brushAdjust.mode === 'marker' ? bar.state.markerScale : bar.state.scale;
                this.hint.textContent = `Größe: ${activeScale} %`;
            }
            this.updatePlacementPreview(this.brushAdjust.anchorWorld);
            return;
        }

        if (this.paintStroke && event.pointerId === this.paintStroke.pointerId) {
            const {terrain} = this.trail;
            if (!terrain) {
                return;
            }
            this.updateRayFromClient(event.clientX, event.clientY, false);
            const hit = this.intersectTerrain();
            if (!hit) {
                return;
            }
            const brushOptions = this.modeling.optionsBar.readBrushOptions();
            if (this.terrainBrush.paintSegment(terrain, this.paintStroke.lastWorld, hit.point, brushOptions)) {
                this.paintStroke.changed = true;
            }
            this.paintStroke.lastWorld.copy(hit.point);
            this.updatePlacementPreview(hit.point);
            return;
        }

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
     * Finishes active Alt + Right-Click adjustment, paint strokes, or terrain drag on pointer release/cancel.
     * @param {PointerEvent} event Pointer up or cancel event.
     */
    onPointerUp = (event) => {
        if (this.brushAdjust && event.pointerId === this.brushAdjust.pointerId) {
            this.endBrushAdjust();
            return;
        }
        if (this.paintStroke && event.pointerId === this.paintStroke.pointerId) {
            this.endPaintStroke();
            return;
        }
        if (!this.drag || event.pointerId !== this.drag.pointerId) {
            return;
        }
        this.endDrag(false);
    };

    /**
     * Ends an active Photoshop-style Alt + Right-Click brush size/hardness drag.
     */
    endBrushAdjust() {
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
        if (this.templateId !== null) {
            this.hint.textContent = this.defaultHintForTemplate(this.templateId);
        }
    }

    /**
     * Ends an active terrain paint stroke and records an undo snapshot if splat pixels changed.
     */
    endPaintStroke() {
        if (!this.paintStroke) {
            return;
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
        this.suppressClick = true;
        if (changed && this.trail.terrain) {
            this.terrainBrush.captureRevision(this.trail.terrain);
            this.onDragCommit?.();
        }
    }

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
