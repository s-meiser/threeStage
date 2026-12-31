import {ObjectProperties} from '../Panels/ObjectProperties.js';
import {PropertyPanel} from '../Panels/PropertyPanel.js';
import {ScenePropertiesPanel} from '../Panels/ScenePropertiesPanel.js';
import {Visibility} from '../Viewport/Visibility.js';
import {LayerTreeDragDrop} from './LayerTreeDragDrop.js';

/** Switches editor tools and exposes the live scene tree for selection, grouping, and drag-and-drop. */
export class Sidebar {

    constructor(root, trail, onEdit, mobile, signal, {groups = null, objects = null, onHierarchyChange = null} = {}) {
        this.root = root;
        this.trail = trail;
        this.onEdit = onEdit;
        this.groups = groups;
        this.objects = objects;
        this.onHierarchyChange = onHierarchyChange;
        this.objectProperties = new ObjectProperties();
        this.scenePropertiesPanel = new ScenePropertiesPanel();
        this.visibility = new Visibility();

        this.tools = [...root.querySelectorAll('[data-editor-tool]')];
        this.views = [...root.querySelectorAll('[data-editor-view]')];
        this.layerList = root.querySelector('[data-editor-layers]');
        this.countLabel = root.querySelector('[data-editor-layers-count]');
        this.deleteButton = root.querySelector('[data-layer-toolbar="delete"]');
        this.rowTemplate = root.querySelector('[data-editor-layer-template]');
        this.instanceTemplate = root.querySelector('[data-editor-layer-instance-template]');

        this.rows = new Map();
        this.expandedIds = new Set();
        this.shared = trail.shared;

        if (trail.terrain?.parent) {
            this.expandedIds.add(trail.terrain.parent.id);
        }

        this.objectPanel = new PropertyPanel(root.querySelector('[data-editor-object-properties]'), root, () => {
            const row = this.rows.get(this.selection?.id);
            if (row) {
                this.refreshRow(row);
            }
            if (this.selection?.userData.placementAsset) {
                trail.scatter?.updateShadows(this.selection.userData.placementAsset);
            }
            if (this.selection?.userData.isCustomGroup) {
                this.groups?.syncNames();
                this.onHierarchyChange?.();
            }
            if (this.selection?.userData.isMarker) {
                const record = this.objects?.records.get(this.selection.userData.markerId);
                if (record) {
                    record.name = this.selection.name || record.name;
                    record.position = this.selection.position.toArray();
                    this.onHierarchyChange?.();
                }
            }
            if (this.selection) {
                this.trail.conformToTerrain?.(this.selection);
            }
            onEdit();
        }, signal);

        this.scenePanel = new PropertyPanel(root.querySelector('[data-editor-scene-properties]'), root, onEdit, signal);
        this.scenePanel.show(this.scenePropertiesPanel.buildSections(this.trail));

        this.rebuildTree();
        const initialRow = this.rows.get(trail.terrain?.id) ?? this.rows.values().next().value;
        if (initialRow) {
            this.select(initialRow);
        }

        this.show(mobile ? null : 'layers');
        root.addEventListener('click', this.handleClick, {signal});
        this.dragDrop = new LayerTreeDragDrop({
            layerList: this.layerList,
            rows: this.rows,
            expandedIds: this.expandedIds,
            trail: this.trail,
            groups: this.groups,
            objects: this.objects,
            onRebuild: () => this.rebuildTree(),
            onSelect: (row) => this.select(row),
            onHierarchyChange: this.onHierarchyChange,
            onEdit: this.onEdit,
            signal
        });
    }

    /**
     * Opens the tool or collapses the sidebar if the same tool was already shown.
     */
    toggle(tool) {
        this.show(this.active === tool ? null : tool);
    }

    /**
     * Synchronizes the pressed tool and the visible panel.
     */
    show(tool) {
        this.active = tool;
        for (const button of this.tools) {
            button.setAttribute('aria-pressed', button.dataset.editorTool === tool);
        }
        for (const view of this.views) {
            view.hidden = view.dataset.editorView !== tool;
        }
    }

    /**
     * Rebuilds the entire layer tree while preserving expanded branches and current selection.
     */
    rebuildTree() {
        const previousSelectionId = this.selection?.id;
        this.rows.clear();

        const visibleRoots = this.trail.scene.children.filter((object) => !object.userData.isEditorHelper);
        this.layerList.replaceChildren(...visibleRoots.map((object) => this.createRow(object)));
        this.updateLayerCount(visibleRoots.length);

        const nextRow = this.rows.get(previousSelectionId)
            ?? this.rows.get(this.trail.terrain?.id)
            ?? this.rows.values().next().value;
        if (nextRow) {
            this.select(nextRow);
        } else {
            this.selection = null;
            this.objectPanel.show([]);
            this.updateToolbarState();
        }
    }

    /**
     * Updates the bottom footer counter to display the current number of top-level layers.
     */
    updateLayerCount(count) {
        if (this.countLabel) {
            this.countLabel.textContent = count === 1 ? '1 Ebene' : `${count} Ebenen`;
        }
    }

    /**
     * Updates the enabled state of the delete button based on whether the selected node is user-owned.
     */
    updateToolbarState() {
        if (this.deleteButton) {
            const deletable = Boolean(this.selection?.userData.isCustomGroup || this.selection?.userData.isMarker);
            this.deleteButton.disabled = !deletable;
        }
    }

    /**
     * Creates a row for an object and nested rows for its children.
     */
    createRow(object) {
        const item = this.rowTemplate.content.firstElementChild.cloneNode(true);
        item.dataset.objectId = object.id;
        const rowElement = item.firstElementChild;
        const [expand, labelContainer, lock, visibility] = rowElement.children;
        const [jump, separator, select] = labelContainer.children;
        const children = item.lastElementChild;

        const isLeafObject = Boolean(object.userData.placementAsset || object.userData.isMarker);
        const childObjects = isLeafObject
            ? []
            : object.children.filter((child) => !child.userData.isEditorHelper);

        rowElement.draggable = Boolean(object.userData.isCustomGroup || object.userData.isMarker);

        const row = {object, rowElement, expand, jump, separator, select, lock, visibility, children};
        this.rows.set(object.id, row);

        expand.hidden = childObjects.length === 0 && !object.userData.placementAsset;
        select.setAttribute('aria-pressed', 'false');

        children.append(...childObjects.map((child) => this.createRow(child)));
        if (this.expandedIds.has(object.id) && !expand.hidden) {
            this.expand(row, true);
        }
        this.refreshRow(row);
        return item;
    }

    /**
     * Updates a row's label, optional marker jump link, lock state, and visibility button state.
     */
    refreshRow({object, jump, separator, select, expand, lock, visibility}) {
        const name = object.name || object.type;
        const asset = this.trail.scatter?.assets.get(object.userData.placementAsset);
        select.textContent = asset ? `${name} (${asset.ids.size})` : name;
        select.title = select.textContent;

        if (object.userData.isMarker && this.objects) {
            const markerIds = [...this.objects.records.keys()];
            const number = markerIds.indexOf(object.userData.markerId) + 1;
            jump.hidden = number <= 0;
            separator.hidden = number <= 0;
            if (number > 0) {
                jump.textContent = `#${number}`;
                jump.title = `${name} im Modeling-Workspace öffnen`;
                jump.setAttribute('aria-label', `${name} (#${number}) im Modeling-Workspace öffnen`);
            }
        } else {
            jump.hidden = true;
            separator.hidden = true;
        }

        expand.setAttribute('aria-label', `Unterobjekte von ${name}`);
        lock.setAttribute('aria-label', `${name} im 3D-Viewport sperren`);
        this.updateLockButton(lock, Boolean(object.userData.locked), this.visibility.isLocked(object.parent));
        visibility.setAttribute('aria-label', `${name} sichtbar`);
        this.updateVisibilityButton(visibility, object.visible);
    }

    /**
     * Refreshes the lock indicator on a row and all of its nested layer rows.
     * @param {import('three').Object3D} object Root object whose subtree lock indicators changed.
     */
    refreshSubtreeRows(object) {
        const row = this.rows.get(object.id);
        if (row) {
            this.refreshRow(row);
        }
        for (const child of object.children) {
            if (!child.userData.isEditorHelper) {
                this.refreshSubtreeRows(child);
            }
        }
    }

    /**
     * Updates a row's lock button icon, ARIA state, and inherited lock indicator.
     * @param {HTMLButtonElement} button Lock toggle button.
     * @param {boolean} ownLocked Whether this node itself is locked.
     * @param {boolean} inheritedLocked Whether an ancestor group/container is locked.
     */
    updateLockButton(button, ownLocked, inheritedLocked) {
        const effectiveLocked = ownLocked || inheritedLocked;
        button.setAttribute('aria-pressed', String(ownLocked));
        if (inheritedLocked && !ownLocked) {
            button.dataset.lockInherited = 'true';
            button.title = 'Durch übergeordnete Ebene gesperrt (klicken für eigene Sperre)';
        } else {
            delete button.dataset.lockInherited;
            button.title = ownLocked ? 'Entsperren (3D-Viewport)' : 'Sperren (3D-Viewport)';
        }
        button.firstElementChild.classList.toggle('fa-lock', effectiveLocked);
        button.firstElementChild.classList.toggle('fa-lock-open', !effectiveLocked);
    }

    /**
     * Shows an object's or an instance's visibility on its eye button.
     */
    updateVisibilityButton(button, visible) {
        button.setAttribute('aria-pressed', visible);
        button.title = visible ? 'Ausblenden' : 'Einblenden';
        button.firstElementChild.classList.toggle('fa-eye', visible);
        button.firstElementChild.classList.toggle('fa-eye-slash', !visible);
    }

    /**
     * Changes the selected object and displays its properties.
     */
    select(row) {
        this.rows.get(this.selection?.id)?.select.setAttribute('aria-pressed', 'false');
        this.selection = row.object;
        row.select.setAttribute('aria-pressed', 'true');
        const terrainPresetCallbacks = row.object === this.trail.terrain ? {
            onSelectPreset: (presetId) => {
                void this.trail.applyTerrainMaterialPreset?.(presetId).then(() => {
                    const currentRow = this.rows.get(this.trail.terrain?.id);
                    if (currentRow && this.selection === this.trail.terrain) {
                        this.select(currentRow);
                    }
                    this.onEdit();
                });
            },
            onReset: () => {
                this.objectPanel.refresh();
                this.onEdit();
            }
        } : null;
        const sections = this.isModel(row.object)
            ? []
            : this.objectProperties.objectProperties(
                row.object,
                this.trail.terrain,
                this.shared,
                row.object.isGroup,
                this.trail.wind,
                terrainPresetCallbacks
            );
        this.objectPanel.show(sections);
        this.updateToolbarState();
    }

    /**
     * Synchronizes the scene tree and inspectors after loading a document or template.
     */
    refresh() {
        this.shared = this.trail.shared;
        if (this.trail.terrain?.parent) {
            this.expandedIds.add(this.trail.terrain.parent.id);
        }
        this.rebuildTree();
        this.objectPanel.refresh();
        this.scenePanel.show(this.scenePropertiesPanel.buildSections(this.trail));
    }

    /**
     * Updates names, counts, and opened lists after editing in Modeling.
     */
    refreshRows() {
        this.rebuildTree();
    }

    /**
     * Rebuilds the model branch after adding, removing, or importing GLB nodes.
     */
    refreshModels() {
        this.rebuildTree();
    }

    /**
     * Expands ancestors, switches to Layers view, and focuses the given object's row.
     */
    reveal(object) {
        for (let ancestor = object?.parent; ancestor && ancestor !== this.trail.scene; ancestor = ancestor.parent) {
            this.expandedIds.add(ancestor.id);
        }
        this.rebuildTree();
        const row = this.rows.get(object?.id);
        if (!row) {
            return;
        }
        this.show('layers');
        this.select(row);
        row.select.focus();
    }

    /**
     * Reveals the active terrain node, expands its PBR Texture Template section, focuses the template selector,
     * and applies a temporary animated CSS focus highlight that fades out automatically.
     */
    revealTerrainMaterial() {
        if (!this.trail.terrain) {
            return;
        }
        this.reveal(this.trail.terrain);
        const section = this.objectPanel.root.querySelector('[data-property-section="terrain-material-preset"]');
        if (!section) {
            return;
        }
        section.open = true;
        section.scrollIntoView({behavior: 'smooth', block: 'nearest'});
        const select = section.querySelector('select');
        select?.focus({preventScroll: true});

        if (this.spotlightTimer) {
            clearTimeout(this.spotlightTimer);
        }
        section.classList.remove('is-spotlight-focus');
        // Force reflow so repeated redirects replay the CSS highlight animation cleanly.
        void section.offsetWidth;
        section.classList.add('is-spotlight-focus');
        this.spotlightTimer = window.setTimeout(() => {
            section.classList.remove('is-spotlight-focus');
            this.spotlightTimer = null;
        }, 2600);
    }

    /**
     * Checks whether a candidate node belongs to a placed GLB inside props.
     */
    isModel(object) {
        if (!this.trail.props) {
            return false;
        }
        for (let parent = object.parent; parent; parent = parent.parent) {
            if (parent === this.trail.props) {
                return true;
            }
        }
        return false;
    }

    /**
     * Populates an expanded scatter asset row with its individual instances.
     */
    showInstances(row) {
        if (!this.trail.scatter) {
            return;
        }
        const {assets, placements} = this.trail.scatter;
        const ids = [...assets.get(row.object.userData.placementAsset).ids];
        if (row.instanceIds?.length === ids.length && ids.every((id, index) => id === row.instanceIds[index])) {
            for (const button of row.children.querySelectorAll('[data-placement-id]')) {
                const visible = placements.get(button.dataset.placementId).visible !== false;
                if (button.getAttribute('aria-pressed') !== String(visible)) {
                    this.updateVisibilityButton(button, visible);
                }
            }
            return;
        }
        const nodes = document.createDocumentFragment();
        let number = 0;
        for (const id of ids) {
            const item = this.instanceTemplate.content.firstElementChild.cloneNode(true);
            const [button, visibilityButton] = item.children;
            button.dataset.layerInstance = id;
            button.textContent = `#${++number}`;
            visibilityButton.dataset.placementId = id;
            visibilityButton.setAttribute('aria-label', `Instanz ${button.textContent} sichtbar`);
            this.updateVisibilityButton(visibilityButton, placements.get(id).visible !== false);
            nodes.append(item);
        }
        row.children.replaceChildren(nodes);
        row.instanceIds = ids;
    }

    /**
     * Shows or hides the child rows of a group or scatter asset.
     */
    expand(row, expanded) {
        const {object, expand, children} = row;
        if (expanded) {
            this.expandedIds.add(object.id);
            if (object.userData.placementAsset) {
                this.showInstances(row);
            }
        } else {
            this.expandedIds.delete(object.id);
        }
        expand.setAttribute('aria-expanded', expanded);
        children.hidden = !expanded;
    }

    /**
     * Resolves the custom group ID of the current selection (or its custom group parent).
     */
    resolveSelectedCustomGroupId() {
        for (let current = this.selection; current && current !== this.trail.scene; current = current.parent) {
            if (current.userData.isCustomGroup) {
                return current.userData.customGroupId;
            }
        }
        return null;
    }

    /**
     * Creates a new top-level custom group and selects it in the layer tree.
     */
    createGroup() {
        if (!this.groups) {
            return;
        }
        const group = this.groups.add(null);
        this.rebuildTree();
        const row = this.rows.get(group.id);
        if (row) {
            this.select(row);
        }
        this.onHierarchyChange?.();
        this.onEdit();
    }

    /**
     * Creates a new subgroup inside the currently selected custom group (or inside a new group if none is selected).
     */
    createSubgroup() {
        if (!this.groups) {
            return;
        }
        let parentGroupId = this.resolveSelectedCustomGroupId();
        if (!parentGroupId) {
            const parentGroup = this.groups.add(null);
            parentGroupId = parentGroup.userData.customGroupId;
            this.expandedIds.add(parentGroup.id);
        } else {
            const parentNode = this.groups.nodes.get(parentGroupId);
            if (parentNode) {
                this.expandedIds.add(parentNode.id);
            }
        }
        const subgroup = this.groups.add(parentGroupId);
        this.rebuildTree();
        const row = this.rows.get(subgroup.id);
        if (row) {
            this.select(row);
        }
        this.onHierarchyChange?.();
        this.onEdit();
    }

    /**
     * Deletes the currently selected custom group or marker.
     */
    deleteSelected() {
        if (!this.selection) {
            return;
        }
        if (this.selection.userData.isCustomGroup && this.groups) {
            const groupId = this.selection.userData.customGroupId;
            const {removedIds, fallbackParentId} = this.groups.remove(groupId);
            this.objects?.clearGroupReferences(removedIds, fallbackParentId);
            this.selection = null;
            this.rebuildTree();
            this.onHierarchyChange?.();
            this.onEdit();
            return;
        }
        if (this.selection.userData.isMarker && this.objects) {
            const markerId = this.selection.userData.markerId;
            this.objects.records.delete(markerId);
            this.selection = null;
            this.onHierarchyChange?.();
            this.rebuildTree();
            this.onEdit();
        }
    }

    /**
     * Handles clicks on tool buttons, footer toolbar buttons, and layer tree rows.
     */
    handleClick = (event) => {
        const button = event.target.closest('button');
        if (!button) {
            return;
        }
        if (button.dataset.editorTool) {
            this.toggle(button.dataset.editorTool);
            return;
        }
        if (button.dataset.layerToolbar) {
            switch (button.dataset.layerToolbar) {
                case 'add-group':
                    this.createGroup();
                    break;
                case 'add-subgroup':
                    this.createSubgroup();
                    break;
                case 'delete':
                    this.deleteSelected();
                    break;
            }
            return;
        }

        const row = this.rows.get(Number(button.closest('[data-object-id]')?.dataset.objectId));
        if (!row) {
            return;
        }

        if (button.dataset.layerInstance !== undefined) {
            this.onSelectInstance?.(row.object.userData.placementAsset, button.dataset.layerInstance);
            return;
        }
        switch (button.dataset.layerAction) {
            case 'expand':
                this.expand(row, row.children.hidden);
                break;
            case 'edit-marker':
                this.onSelectMarker?.(row.object.userData.markerId);
                break;
            case 'select':
                if (this.isModel(row.object)) {
                    this.onSelectModel?.(row.object);
                } else {
                    this.select(row);
                }
                break;
            case 'lock': {
                const locked = !Boolean(row.object.userData.locked);
                if (locked) {
                    row.object.userData.locked = true;
                } else {
                    delete row.object.userData.locked;
                }
                if (row.object.userData.isMarker && this.objects) {
                    const record = this.objects.records.get(row.object.userData.markerId);
                    if (record) {
                        record.locked = locked;
                    }
                }
                this.refreshSubtreeRows(row.object);
                this.onEdit();
                break;
            }
            case 'visibility':
                row.object.visible = !row.object.visible;
                this.refreshRow(row);
                if (row.object === this.selection) {
                    this.objectPanel.refresh();
                }
                this.onEdit();
                break;
            case 'visibility-object': {
                const visible = this.trail.scatter?.toggleVisibility(button.dataset.placementId);
                if (visible !== undefined) {
                    this.updateVisibilityButton(button, visible);
                    this.onEdit();
                }
                break;
            }
        }
    };

}
