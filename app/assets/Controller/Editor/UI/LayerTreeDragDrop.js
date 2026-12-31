/**
 * Handles HTML5 drag-and-drop reordering and group reparenting within the Layout layer tree.
 */
export class LayerTreeDragDrop {
    /** @type {import('three').Object3D | null} */
    draggedObject = null;
    /** @type {object | null} */
    dropTarget = null;

    /**
     * @param {object} options Tree references and sidebar callbacks.
     * @param {HTMLElement} options.layerList Layer tree UL/OL root element.
     * @param {Map<number, object>} options.rows Active sidebar row descriptors keyed by Object3D ID.
     * @param {Set<number>} options.expandedIds Set of expanded Object3D IDs.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} options.trail Active editor scene.
     * @param {import('../Data/SceneGroups.js').SceneGroups | null} options.groups Custom layer groups.
     * @param {import('../Data/SceneObjects.js').SceneObjects | null} options.objects Waypoint markers store.
     * @param {() => void} options.onRebuild Rebuilds the sidebar layer tree.
     * @param {(row: object) => void} options.onSelect Selects a row after moving it.
     * @param {() => void} [options.onHierarchyChange] Notifies listeners after hierarchy mutation.
     * @param {() => void} options.onEdit Marks the scene edited.
     * @param {AbortSignal} options.signal Cleans up DOM drag listeners.
     */
    constructor({
        layerList,
        rows,
        expandedIds,
        trail,
        groups,
        objects,
        onRebuild,
        onSelect,
        onHierarchyChange = null,
        onEdit,
        signal
    }) {
        this.layerList = layerList;
        this.rows = rows;
        this.expandedIds = expandedIds;
        this.trail = trail;
        this.groups = groups;
        this.objects = objects;
        this.onRebuild = onRebuild;
        this.onSelect = onSelect;
        this.onHierarchyChange = onHierarchyChange;
        this.onEdit = onEdit;

        this.bindEvents(signal);
    }

    /**
     * Attaches drag-and-drop listeners to the layer list container.
     * @param {AbortSignal} signal Cleanup signal.
     */
    bindEvents(signal) {
        this.layerList.addEventListener('dragstart', (event) => {
            const item = event.target.closest('[data-object-id]');
            const row = this.rows.get(Number(item?.dataset.objectId));
            if (!row || !(row.object.userData.isCustomGroup || row.object.userData.isMarker)) {
                event.preventDefault();
                return;
            }
            this.draggedObject = row.object;
            row.rowElement.classList.add('is-dragging');
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', String(row.object.id));
        }, {signal});

        this.layerList.addEventListener('dragover', (event) => {
            if (!this.draggedObject) {
                return;
            }
            const resolved = this.resolveDropTarget(event);
            this.clearDropIndicator();
            if (!resolved) {
                return;
            }
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
            this.dropTarget = resolved;
            if (resolved.mode === 'root') {
                this.layerList.dataset.dropRoot = 'true';
            } else {
                resolved.row.rowElement.dataset.dropPosition = resolved.mode;
            }
        }, {signal});

        this.layerList.addEventListener('dragleave', (event) => {
            if (!this.layerList.contains(event.relatedTarget)) {
                this.clearDropIndicator();
            }
        }, {signal});

        this.layerList.addEventListener('drop', (event) => {
            if (!this.draggedObject || !this.dropTarget) {
                this.finishDrag();
                return;
            }
            event.preventDefault();
            this.applyDrop(this.draggedObject, this.dropTarget);
            this.finishDrag();
        }, {signal});

        this.layerList.addEventListener('dragend', () => this.finishDrag(), {signal});
    }

    /**
     * Determines the drop mode ('inside', 'before', 'after', or 'root') for the current pointer position.
     * @param {DragEvent} event Layer list dragover event.
     * @returns {object | null}
     */
    resolveDropTarget(event) {
        const rowElement = event.target.closest('.editor-layers__row');
        if (!rowElement) {
            return {mode: 'root', parentGroupId: null, referenceObject: null};
        }

        const item = rowElement.closest('[data-object-id]');
        const row = this.rows.get(Number(item?.dataset.objectId));
        if (!row || row.object === this.draggedObject) {
            return null;
        }

        const rect = rowElement.getBoundingClientRect();
        const ratio = (event.clientY - rect.top) / rect.height;
        const targetObj = row.object;

        let mode;
        let parentGroupId = null;
        let referenceObject = null;

        if (targetObj.userData.isCustomGroup && ratio > 0.22 && ratio < 0.78) {
            mode = 'inside';
            parentGroupId = targetObj.userData.customGroupId;
        } else if (targetObj.parent === this.trail.scene || targetObj.parent?.userData.isCustomGroup) {
            mode = ratio <= 0.5 ? 'before' : 'after';
            parentGroupId = targetObj.parent.userData.customGroupId ?? null;
            referenceObject = targetObj;
        } else {
            return null;
        }

        if (this.draggedObject.userData.isCustomGroup) {
            const draggedGroupId = this.draggedObject.userData.customGroupId;
            if (this.groups?.isDescendant(parentGroupId, draggedGroupId)) {
                return null;
            }
        }

        return {mode, row, parentGroupId, referenceObject};
    }

    /**
     * Applies a validated drag-and-drop move to SceneGroups / SceneObjects and updates the scene tree.
     * @param {import('three').Object3D} dragged Dragged group or marker object.
     * @param {{mode: string, parentGroupId: string | null, referenceObject: import('three').Object3D | null}} target Drop target descriptor.
     */
    applyDrop(dragged, {mode, parentGroupId, referenceObject}) {
        const parentNode = (parentGroupId && this.groups?.nodes.get(parentGroupId)) || this.trail.scene;

        if (dragged.userData.isCustomGroup && this.groups) {
            const moved = this.groups.move(dragged.userData.customGroupId, parentGroupId, referenceObject, mode);
            if (!moved) {
                return;
            }
        } else if (dragged.userData.isMarker && this.objects && this.groups) {
            const record = this.objects.records.get(dragged.userData.markerId);
            if (!record) {
                return;
            }
            record.groupId = parentGroupId;
            this.groups.insertChild(parentNode, dragged, referenceObject, mode);
        } else {
            return;
        }

        if (mode === 'inside' && parentNode !== this.trail.scene) {
            this.expandedIds.add(parentNode.id);
        }

        this.onRebuild();
        const movedRow = this.rows.get(dragged.id);
        if (movedRow) {
            this.onSelect(movedRow);
        }
        this.onHierarchyChange?.();
        this.onEdit();
    }

    /**
     * Clears visual drop highlight attributes from the layer list.
     */
    clearDropIndicator() {
        delete this.layerList.dataset.dropRoot;
        for (const {rowElement} of this.rows.values()) {
            delete rowElement.dataset.dropPosition;
        }
        this.dropTarget = null;
    }

    /**
     * Resets drag state and removes dragging classes.
     */
    finishDrag() {
        this.clearDropIndicator();
        for (const {rowElement} of this.rows.values()) {
            rowElement.classList.remove('is-dragging');
        }
        this.draggedObject = null;
    }

}
