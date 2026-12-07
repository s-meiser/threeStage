import {Box3, MathUtils, Vector3} from 'three';
import {Resources} from '../Assets/Resources.js';
import {OBJECT_TEMPLATES} from '../Data/Constants.js';
import {InstancePanel} from '../Panels/InstancePanel.js';
import {MarkerPanel} from '../Panels/MarkerPanel.js';
import {ObjectProperties} from '../Panels/ObjectProperties.js';
import {PropertyPanel} from '../Panels/PropertyPanel.js';
import {TerrainPanel} from '../Panels/TerrainPanel.js';
import {Props} from '../World/Props.js';
import {AssetBrowser} from './AssetBrowser.js';

/** Handles the Modeling tool palette, asset browser, inspector, and narrow-screen panels. */
export class ModelingWorkspace {
    active = false;
    placing = false;
    inspectorOpen = false;
    /** @type {((templateId: string) => void) | null} */
    onRequestPlacement = null;
    resources = new Resources();
    propsBuilder = new Props();
    objectProperties = new ObjectProperties();

    constructor({
        host,
        sidebar,
        objects,
        groups = null,
        terrain,
        trail,
        mobile,
        onMarkerEdit,
        onTerrainEdit,
        onInstanceEdit,
        onInstanceSelect,
        onModelTreeChange,
        onCancelPlacement,
        onReveal,
        signal
    }) {
        this.objects = objects;
        this.groups = groups;
        this.trail = trail;
        this.mobile = mobile;
        this.signal = signal;
        this.onMarkerEdit = onMarkerEdit;
        this.onInstanceEdit = onInstanceEdit;
        this.onCancelPlacement = onCancelPlacement;

        this.tools = host.querySelector('#editor-modeling-tools');
        this.placementHint = host.querySelector('[data-editor-placement-hint]');
        this.inspector = host.querySelector('#editor-modeling-properties');
        this.inspectorView = this.inspector.querySelector('[data-modeling-properties-view]');
        this.inspectorToggle = host.querySelector('[data-modeling-properties-toggle]');
        this.selectionTool = this.tools.querySelector('[data-modeling-select]');
        this.addMenu = this.tools.querySelector('details');
        this.addTool = this.addMenu.querySelector('summary');
        this.templates = this.addMenu.querySelector('[data-modeling-templates]');
        const {scatter} = trail;

        this.assetBrowser = new AssetBrowser({
            dialog: host.querySelector('[data-asset-browser]'),
            toggleButton: this.inspector.querySelector('[data-modeling-tool="asset-browser"]'),
            catalog: trail.assetCatalog,
            onSelectAsset: (asset) => this.prepareAssetPlacement(asset),
            signal
        });

        this.breadcrumb = this.inspector.querySelector('[data-modeling-breadcrumb]');
        this.breadcrumb.addEventListener('click', (event) => {
            const button = event.target.closest('[data-modeling-path-index]');
            if (button) {
                onReveal(this.path[Number(button.dataset.modelingPathIndex)].object);
            }
        }, {signal});

        this.markerPanel = new MarkerPanel(
            this.inspector,
            sidebar,
            objects,
            groups,
            (id) => this.selectMarker(id),
            () => {
                this.updateBreadcrumb();
                onMarkerEdit();
            },
            signal
        );
        this.terrainPanel = new TerrainPanel(this.inspector, sidebar, terrain, (id) => this.selectTerrain(id), () => {
            this.updateBreadcrumb();
            onTerrainEdit();
        }, signal);
        this.instancePanel = new InstancePanel(this.inspector, sidebar, scatter, onInstanceEdit, () => {
            this.updateBreadcrumb();
            onInstanceSelect();
        }, signal);

        this.scatterControls = this.inspector.querySelector('[data-modeling-scatter-controls]');
        this.assetSelect = this.inspector.querySelector('[data-modeling-placement-asset]');
        this.modelPanel = new PropertyPanel(this.inspector.querySelector('[data-editor-model-properties]'), sidebar, () => {
            this.updateBreadcrumb();
            onInstanceEdit();
        }, signal);
        this.onModelTreeChange = onModelTreeChange;

        this.modelRemove = this.inspector.querySelector('[data-editor-model-remove-template]').content.firstElementChild.cloneNode(true);
        this.modelRemove.querySelector('button').addEventListener('click', () => {
            this.resources.disposeModelEdits(this.model, trail.shared);
            this.model.removeFromParent();
            this.selectModel();
            this.onModelTreeChange();
            this.addTool.focus();
        }, {signal});

        this.optionTemplate = this.tools.querySelector('[data-modeling-template-option]');
        this.submenuTemplate = this.tools.querySelector('[data-modeling-submenu-template]');
        this.browserOptionTemplate = this.tools.querySelector('[data-modeling-browser-option]');
        this.assetSelect.addEventListener('change', () => this.selectInstance(this.assetSelect.value || undefined), {signal});
        this.rebuildSceneCapabilities();

        this.addMenu.addEventListener('toggle', () => {
            if (this.addMenu.open) {
                void this.loadCatalogForAddMenu();
            }
        }, {signal});
        this.templates.addEventListener('click', (event) => {
            const browserButton = event.target.closest('[data-modeling-open-browser]');
            if (browserButton) {
                this.closeAddMenu();
                this.assetBrowser.open();
                return;
            }
            const assetButton = event.target.closest('[data-modeling-asset]');
            if (assetButton) {
                const asset = this.trail.assetCatalog.getAsset(assetButton.dataset.modelingAsset);
                this.closeAddMenu();
                this.addTool.focus();
                if (asset) {
                    void this.prepareAssetPlacement(asset);
                }
            }
        }, {signal});

        this.inspectorToggle.addEventListener('click', () => {
            this.inspectorOpen = !this.inspectorOpen;
            this.updatePanels();
        }, {signal});
        host.ownerDocument.addEventListener('pointerdown', (event) => {
            if (!this.addMenu.contains(event.target)) {
                this.closeAddMenu();
            }
        }, {signal});
        this.addMenu.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.addMenu.open) {
                event.stopPropagation();
                this.closeAddMenu();
                this.addTool.focus();
            }
        }, {signal});
        mobile.addEventListener('change', () => this.updatePanels(), {signal});
    }

    /**
     * Returns the marker ID selected in Modeling, if active.
     */
    get selectedMarkerId() {
        return this.active ? this.markerPanel.id : undefined;
    }

    /**
     * Returns the scatter placement ID selected in Modeling, if active.
     */
    get selectedPlacementId() {
        return this.active ? this.instancePanel.id : undefined;
    }

    /**
     * Returns the selected GLB model or child node, if active.
     */
    get selectedModel() {
        return this.active ? this.model : undefined;
    }

    /**
     * Closes the Cube+ add menu and collapses any open category submenus inside it.
     */
    closeAddMenu() {
        this.addMenu.open = false;
        for (const submenu of this.addMenu.querySelectorAll('.editor-modeling-tools__submenu[open]')) {
            submenu.open = false;
        }
    }

    /**
     * Loads catalog metadata once so the Cube+ menu can display categorized model submenus without preloading GLBs.
     * @returns {Promise<void>}
     */
    async loadCatalogForAddMenu() {
        if (this.trail.assetCatalog.loaded) {
            return;
        }
        try {
            await this.trail.assetCatalog.load(this.signal);
            if (!this.signal?.aborted) {
                this.rebuildSceneCapabilities();
            }
        } catch {
            // Keep basic menu items usable even if the catalog request fails.
        }
    }

    /**
     * Activates or deactivates the Modeling workspace UI.
     * @param {boolean} active Whether the Modeling workspace is currently active.
     */
    setActive(active) {
        this.active = active;
        if (active) {
            void this.loadCatalogForAddMenu();
        } else {
            this.closeAddMenu();
            this.assetBrowser.close();
        }
        this.updatePanels();
    }

    /**
     * Sets whether the next viewport click places an object.
     * @param {boolean} placing Whether placement mode is active.
     * @param {string | null} [templateId=null] Optional active placement template key.
     */
    setPlacing(placing, templateId = null) {
        this.placing = placing;
        this.selectionTool.setAttribute('aria-pressed', !placing);
        let assetId = null;
        if (placing && templateId) {
            assetId = templateId.startsWith('asset:')
                ? templateId.slice('asset:'.length)
                : (OBJECT_TEMPLATES.has(templateId) ? templateId : null);
        }
        this.assetBrowser.setSelectedAsset(assetId);
        if (placing && this.mobile.matches) {
            this.assetBrowser.close();
        }
        this.updatePanels();
    }

    /**
     * Synchronizes toolbar and collapsible inspector visibility across screen sizes.
     */
    updatePanels() {
        const narrow = this.mobile.matches;
        this.tools.hidden = !this.active;
        this.inspector.hidden = !this.active || (narrow && this.placing);
        if (this.inspectorView) {
            this.inspectorView.hidden = narrow && (!this.inspectorOpen || this.placing);
        }
        this.inspectorToggle.hidden = !this.active || !narrow || this.placing;
        this.inspectorToggle.setAttribute('aria-expanded', Boolean(this.inspectorView && !this.inspectorView.hidden));
    }

    /**
     * Prepares a catalog asset (built-in marker or lazy-loaded GLB model) and arms viewport click placement.
     * @param {import('../Assets/AssetCatalog.js').AssetEntry} asset Selected catalog entry.
     * @returns {Promise<void>}
     */
    async prepareAssetPlacement(asset) {
        if (asset.kind === 'marker') {
            this.closeAddMenu();
            this.onRequestPlacement?.(asset.id);
            return;
        }
        const needsDownload = !this.trail.models?.[asset.id];
        if (needsDownload && this.placementHint) {
            this.placementHint.textContent = `„${asset.label}“ wird geladen …`;
            this.placementHint.hidden = false;
        }
        try {
            await this.trail.ensureModel(asset.id, asset.url);
            if (this.signal?.aborted) {
                return;
            }
            this.closeAddMenu();
            this.onRequestPlacement?.(`asset:${asset.id}`);
        } catch (error) {
            if (needsDownload && this.placementHint && !this.placing) {
                this.placementHint.hidden = true;
            }
            throw error;
        }
    }

    /**
     * Creates a new waypoint at the clicked world position and selects it.
     */
    addMarker(templateId, position) {
        const id = this.objects.add(templateId, position);
        this.markerPanel.refresh();
        this.selectMarker(id);
        this.markerPanel.rows.get(id)?.focus();
    }

    /**
     * Selects a waypoint in the inspector and updates its breadcrumb path.
     */
    selectMarker(id) {
        this.clearModel();
        this.terrainPanel.select();
        this.instancePanel.show();
        this.assetSelect.value = '';
        this.markerPanel.select(id);
        this.inspectorOpen = id !== undefined;
        this.updatePanels();
        this.updateBreadcrumb();
        this.onMarkerEdit();
        if (id === undefined) {
            this.addTool.focus();
        }
    }

    /**
     * Selects a terrain operation in the Gelände panel.
     */
    selectTerrain(id) {
        this.onCancelPlacement?.();
        this.clearModel();
        this.markerPanel.select();
        this.instancePanel.show();
        this.assetSelect.value = '';
        this.terrainPanel.select(id);
        this.inspectorOpen = true;
        this.updatePanels();
        this.updateBreadcrumb();
        this.onMarkerEdit();
    }

    /**
     * Selects a scatter placement group and optional instance ID.
     */
    selectInstance(assetId, id) {
        this.clearModel();
        this.markerPanel.select();
        this.terrainPanel.select();
        this.instancePanel.show(assetId, id);
        this.assetSelect.value = assetId ?? '';
        this.inspectorOpen = true;
        this.updatePanels();
        this.updateBreadcrumb();
        this.onMarkerEdit();
    }

    /**
     * Selects a placed GLB model or child node.
     */
    selectModel(object) {
        this.model = object;
        this.markerPanel.select();
        this.terrainPanel.select();
        this.instancePanel.show();
        this.assetSelect.value = '';
        const sections = object
            ? this.objectProperties.objectProperties(object, this.trail.terrain, this.trail.shared)
            : [];
        if (object && this.trail.props && object.parent === this.trail.props) {
            sections[0].actions = this.modelRemove;
        }
        this.modelPanel.show(sections);
        this.inspectorOpen = Boolean(object);
        this.updatePanels();
        this.updateBreadcrumb();
        this.onMarkerEdit();
    }

    /**
     * Places a clone of a loaded GLB asset onto the terrain at the clicked world position.
     * @param {string} assetId Unique catalog asset identifier.
     * @param {Vector3} position Target world-space terrain hit point.
     */
    addModel(assetId, position) {
        const asset = this.trail.assetCatalog.getAsset(assetId);
        const source = this.trail.models?.[assetId];
        if (!asset || !source) {
            return;
        }
        const props = this.trail.ensurePropsGroup();
        const model = this.propsBuilder.createProp(source, asset.id, MathUtils.generateUUID());
        const bounds = new Box3().setFromObject(model);
        const rawHeight = bounds.max.y - bounds.min.y;
        const scale = rawHeight > 0 ? asset.height / rawHeight : 1;
        const anchor = bounds.getCenter(new Vector3());
        anchor.y = bounds.min.y;
        model.name = asset.label;
        model.scale.setScalar(scale);
        model.position.copy(props.worldToLocal(position)).addScaledVector(anchor, -scale);
        props.add(model);
        this.onModelTreeChange();
        this.selectModel(model);
    }

    /**
     * Refreshes the selected marker's live inspector fields and scene mesh after dragging.
     */
    refreshMarkerTransform() {
        this.markerPanel.panel.refresh();
        this.onMarkerEdit();
    }

    /**
     * Refreshes the selected GLB model's live inspector fields and redraws after dragging.
     */
    refreshModelTransform() {
        this.modelPanel.refresh();
        this.onInstanceEdit();
    }

    /**
     * Clears active GLB model selection bindings.
     */
    clearModel() {
        if (this.model) {
            this.model = undefined;
            this.modelPanel.show([]);
        }
    }

    /**
     * Renders the breadcrumb trail leading from Layout groups to the active selection.
     */
    updateBreadcrumb() {
        const {scatter, props} = this.trail;
        const {placementAsset, id, ids} = this.instancePanel;
        const path = [];
        const addObject = (object) => path.push({label: object.name || object.type, object});

        if (this.model && props) {
            let root = this.model;
            while (root.parent && root.parent !== props) {
                root = root.parent;
            }
            addObject(props);
            if (root !== this.model) {
                addObject(root);
            }
            addObject(this.model);
        } else if (placementAsset && scatter?.assets.has(placementAsset)) {
            const {group} = scatter.assets.get(placementAsset);
            if (group.parent === scatter.grass) {
                addObject(scatter.grass);
            }
            addObject(group);
            if (id) {
                path.push({label: `#${ids.indexOf(id) + 1}`});
            }
        } else if (this.markerPanel.id) {
            const marker = this.objects.records.get(this.markerPanel.id);
            if (marker) {
                for (const groupNode of this.groups?.getGroupChain(marker.groupId) ?? []) {
                    addObject(groupNode);
                }
                path.push({label: marker.name});
            }
        } else if (this.terrainPanel.id && this.trail.terrain) {
            addObject(this.trail.terrain.parent);
            addObject(this.trail.terrain);
            path.push({label: this.terrainPanel.selectedLabel()});
        }

        this.path = path;
        const list = document.createElement('ol');
        path.forEach(({label, object}, index) => {
            const item = document.createElement('li');
            if (object && index < path.length - 1) {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.modelingPathIndex = index;
                button.textContent = label;
                item.append(button);
            } else {
                item.setAttribute('aria-current', 'location');
                item.textContent = label;
            }
            list.append(item);
        });
        this.breadcrumb.hidden = path.length === 0;
        this.breadcrumb.replaceChildren(list);
    }

    /**
     * Synchronizes group dropdowns, marker rows, and breadcrumbs when hierarchy changes in Layout.
     */
    syncHierarchy() {
        this.markerPanel.refresh();
        this.updateBreadcrumb();
    }

    /**
     * Rebuilds available scatter inspector options and categorized catalog submenus in the Cube+ menu.
     */
    rebuildSceneCapabilities() {
        const {scatter, assetCatalog} = this.trail;
        this.instancePanel.world = scatter;

        const scatterGroups = scatter ? [...scatter.assets].map(([id, {group, label}]) => (
            [id, {label: group.parent === scatter.grass ? `Gras · ${label}` : label}]
        )) : [];

        if (this.scatterControls) {
            this.scatterControls.hidden = scatterGroups.length === 0;
        }
        this.assetSelect.replaceChildren(
            new Option('Auswählen …', ''),
            ...scatterGroups.map(([id, {label}]) => new Option(label, id))
        );

        const menuItems = [];
        if (assetCatalog?.loaded && this.submenuTemplate) {
            const grouped = new Map();
            for (const asset of assetCatalog.getAssets()) {
                if (!grouped.has(asset.category)) {
                    grouped.set(asset.category, []);
                }
                grouped.get(asset.category).push(asset);
            }

            for (const category of assetCatalog.getCategories()) {
                const categoryAssets = grouped.get(category.id);
                if (!categoryAssets?.length) {
                    continue;
                }
                const submenuItem = this.submenuTemplate.content.firstElementChild.cloneNode(true);
                submenuItem.querySelector('.editor-modeling-tools__submenu-label').textContent = category.label;
                const list = submenuItem.querySelector('.editor-modeling-tools__subitems');
                list.append(...categoryAssets.map((asset) => {
                    const option = this.optionTemplate.content.firstElementChild.cloneNode(true);
                    const button = option.firstElementChild;
                    delete button.dataset.modelingTemplate;
                    button.dataset.modelingAsset = asset.id;
                    button.textContent = asset.label;
                    return option;
                }));
                menuItems.push(submenuItem);
            }
        }

        if (menuItems.length === 0) {
            menuItems.push(...[...OBJECT_TEMPLATES].map(([id, {label}]) => {
                const item = this.optionTemplate.content.firstElementChild.cloneNode(true);
                const button = item.firstElementChild;
                button.dataset.modelingTemplate = id;
                button.textContent = label;
                return item;
            }));
        }

        if (this.browserOptionTemplate) {
            menuItems.push(this.browserOptionTemplate.content.firstElementChild.cloneNode(true));
        }

        this.templates.replaceChildren(...menuItems);
    }

    /**
     * Reloads the inspector after opening a project or switching templates.
     */
    refresh() {
        this.rebuildSceneCapabilities();
        this.clearModel();
        this.markerPanel.refresh();
        this.terrainPanel.refresh();
        this.instancePanel.show();
        this.updateBreadcrumb();
        this.onMarkerEdit();
    }

}
