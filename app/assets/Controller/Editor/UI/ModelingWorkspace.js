import {Box3, MathUtils, Vector3} from 'three';
import {Resources} from '../Assets/Resources.js';
import {OBJECT_TEMPLATES, TERRAIN_BRUSH_LAYERS, TERRAIN_GENERATORS} from '../Data/Constants.js';
import {InstancePanel} from '../Panels/InstancePanel.js';
import {MarkerPanel} from '../Panels/MarkerPanel.js';
import {ObjectProperties} from '../Panels/ObjectProperties.js';
import {PropertyPanel} from '../Panels/PropertyPanel.js';
import {TerrainPanel} from '../Panels/TerrainPanel.js';
import {Props} from '../World/Props.js';
import {AssetBrowser} from './AssetBrowser.js';
import {ModelingOverview} from './ModelingOverview.js';
import {PlacementOptionsBar} from './PlacementOptionsBar.js';
import {SelectionBreadcrumb} from './SelectionBreadcrumb.js';

/** Handles the Modeling tool palette, asset browser, inspector, and narrow-screen panels. */
export class ModelingWorkspace {
    active = false;
    placing = false;
    handMode = false;
    spaceHandActive = false;
    inspectorOpen = false;
    /** @type {((templateId: string) => void) | null} */
    onRequestPlacement = null;
    /** @type {(() => void) | null} */
    onNavigationModeChange = null;
    /** @type {(() => void) | null} */
    onOptionsChange = null;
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
        this.terrainOperations = terrain;
        this.trail = trail;
        this.mobile = mobile;
        this.signal = signal;
        this.onMarkerEdit = onMarkerEdit;
        this.onTerrainEdit = onTerrainEdit;
        this.onInstanceEdit = onInstanceEdit;
        this.onModelTreeChange = onModelTreeChange;
        this.onCancelPlacement = onCancelPlacement;

        this.viewport = host.querySelector('[data-scene-editor-target="viewport"]');
        this.tools = host.querySelector('#editor-modeling-tools');
        this.placementHint = host.querySelector('[data-editor-placement-hint]');
        this.inspector = host.querySelector('#editor-modeling-properties');
        this.inspectorView = this.inspector.querySelector('[data-modeling-properties-view]');
        this.inspectorToggle = host.querySelector('[data-modeling-properties-toggle]');
        this.handTool = this.tools.querySelector('[data-modeling-hand]');
        this.selectionTool = this.tools.querySelector('[data-modeling-select]');
        this.addMenu = this.tools.querySelector('details:not([data-modeling-terrain-menu]):not([data-modeling-paint-menu])');
        this.addTool = this.addMenu.querySelector('summary');
        this.templates = this.addMenu.querySelector('[data-modeling-templates]');
        this.terrainMenu = this.tools.querySelector('[data-modeling-terrain-menu]');
        this.terrainTool = this.terrainMenu?.querySelector('summary') ?? null;
        this.terrainTemplates = this.terrainMenu?.querySelector('[data-modeling-terrain-templates]') ?? null;
        this.paintMenu = this.tools.querySelector('[data-modeling-paint-menu]');
        this.paintTool = this.paintMenu?.querySelector('summary') ?? null;
        this.paintTemplates = this.paintMenu?.querySelector('[data-modeling-paint-templates]') ?? null;

        this.assetBrowser = new AssetBrowser({
            dialog: host.querySelector('[data-asset-browser]'),
            toggleButton: this.inspector.querySelector('[data-modeling-tool="asset-browser"]'),
            catalog: trail.assetCatalog,
            onSelectAsset: (asset) => this.prepareAssetPlacement(asset),
            signal
        });
        this.optionsBar = new PlacementOptionsBar(host.querySelector('[data-tool-options-bar]'), {
            onCancel: () => this.onCancelPlacement?.(),
            onChange: () => this.onOptionsChange?.(),
            signal
        });
        this.selectionBreadcrumb = new SelectionBreadcrumb({
            inspector: this.inspector,
            onReveal,
            signal
        });
        this.breadcrumb = this.selectionBreadcrumb.breadcrumb;
        this.overview = new ModelingOverview({
            inspector: this.inspector,
            tools: this.tools,
            templates: this.templates,
            trail,
            objects,
            terrainOperations: terrain,
            onSelectModel: (model) => this.selectModel(model),
            onSelectScatter: (assetId) => this.selectInstance(assetId),
            signal
        });

        this.markerPanel = new MarkerPanel(
            this.inspector,
            sidebar,
            objects,
            groups,
            (id) => this.selectMarker(id),
            () => {
                this.updateSelectionHeader();
                this.updateBreadcrumb();
                onMarkerEdit();
            },
            signal
        );
        this.terrainPanel = new TerrainPanel(this.inspector, sidebar, terrain, (id) => this.selectTerrain(id), () => {
            this.syncOverview();
            this.updateSelectionHeader();
            this.updateBreadcrumb();
            onTerrainEdit();
        }, signal);
        this.instancePanel = new InstancePanel(this.inspector, sidebar, trail.scatter, onInstanceEdit, () => {
            this.updateSelectionHeader();
            this.updateBreadcrumb();
            onInstanceSelect();
        }, signal);
        this.modelPanel = new PropertyPanel(this.inspector.querySelector('[data-editor-model-properties]'), sidebar, () => {
            if (this.model) {
                this.trail.conformToTerrain?.(this.model);
            }
            this.refreshModelList();
            this.updateSelectionHeader();
            this.updateBreadcrumb();
            onInstanceEdit();
        }, signal);

        this.modelRemove = this.inspector.querySelector('[data-editor-model-remove-template]').content.firstElementChild.cloneNode(true);
        this.modelRemove.querySelector('button').addEventListener('click', () => {
            this.resources.disposeModelEdits(this.model, trail.shared);
            this.model.removeFromParent();
            this.selectModel();
            this.onModelTreeChange();
            this.refreshModelList();
            this.addTool.focus();
        }, {signal});

        this.optionTemplate = this.tools.querySelector('[data-modeling-template-option]');
        this.populateTerrainMenu();
        this.populatePaintMenu();
        this.rebuildSceneCapabilities();
        this.initToolMenus(host, signal);
        mobile.addEventListener('change', () => this.updatePanels(), {signal});
    }

    /**
     * Binds toolbar dropdown menus, outside-click dismissal, Escape closing, and tool buttons.
     * @param {HTMLElement} host Editor root container.
     * @param {AbortSignal} signal Cleanup signal.
     */
    initToolMenus(host, signal) {
        this.addMenu.addEventListener('toggle', () => {
            if (this.addMenu.open) {
                if (this.terrainMenu) {
                    this.terrainMenu.open = false;
                }
                if (this.paintMenu) {
                    this.paintMenu.open = false;
                }
                void this.loadCatalogForAddMenu();
            }
        }, {signal});
        this.terrainMenu?.addEventListener('toggle', () => {
            if (this.terrainMenu.open) {
                this.addMenu.open = false;
                if (this.paintMenu) {
                    this.paintMenu.open = false;
                }
            }
        }, {signal});
        this.paintMenu?.addEventListener('toggle', () => {
            if (this.paintMenu.open) {
                this.addMenu.open = false;
                if (this.terrainMenu) {
                    this.terrainMenu.open = false;
                }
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
            if (!this.addMenu.contains(event.target)
                && !this.terrainMenu?.contains(event.target)
                && !this.paintMenu?.contains(event.target)) {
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
        this.terrainMenu?.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.terrainMenu.open) {
                event.stopPropagation();
                this.closeAddMenu();
                this.terrainTool?.focus();
            }
        }, {signal});
        this.paintMenu?.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.paintMenu.open) {
                event.stopPropagation();
                this.closeAddMenu();
                this.paintTool?.focus();
            }
        }, {signal});
        this.handTool?.addEventListener('click', () => {
            this.closeAddMenu();
            this.setHandMode(true);
            this.onCancelPlacement?.();
        }, {signal});
        this.selectionTool.addEventListener('click', () => {
            this.setHandMode(false);
        }, {signal});
    }

    /** Returns the marker ID selected in Modeling, if active. */
    get selectedMarkerId() {
        return this.active ? this.markerPanel.id : undefined;
    }

    /** Returns the scatter placement ID selected in Modeling, if active. */
    get selectedPlacementId() {
        return this.active ? this.instancePanel.id : undefined;
    }

    /** Returns the selected GLB model or child node, if active. */
    get selectedModel() {
        return this.active ? this.model : undefined;
    }

    /** Populates the terrain tool submenu from registered procedural terrain generators. */
    populateTerrainMenu() {
        if (!this.terrainTemplates) {
            return;
        }
        this.terrainTemplates.replaceChildren(...[...TERRAIN_GENERATORS].map(([key, {label}]) => {
            const item = this.optionTemplate.content.firstElementChild.cloneNode(true);
            const button = item.firstElementChild;
            delete button.dataset.modelingTemplate;
            button.dataset.modelingTerrainTemplate = key;
            button.textContent = label;
            return item;
        }));
    }

    /** Populates the terrain brush submenu from registered PBR terrain paint layers. */
    populatePaintMenu() {
        if (!this.paintTemplates) {
            return;
        }
        this.paintTemplates.replaceChildren(...[...TERRAIN_BRUSH_LAYERS].map(([key, {label}]) => {
            const item = this.optionTemplate.content.firstElementChild.cloneNode(true);
            const button = item.firstElementChild;
            delete button.dataset.modelingTemplate;
            button.dataset.modelingPaintLayer = key;
            button.textContent = label;
            return item;
        }));
    }

    /** Closes the Cube+ add menu, terrain submenu, and paint submenu. */
    closeAddMenu() {
        this.addMenu.open = false;
        if (this.terrainMenu) {
            this.terrainMenu.open = false;
        }
        if (this.paintMenu) {
            this.paintMenu.open = false;
        }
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

    /** Returns whether camera navigation (Hand mode or temporary Space-hold) is currently active. */
    get isHandActive() {
        return this.handMode || this.spaceHandActive;
    }

    /** Activates or deactivates the persistent Hand navigation mode in Modeling. */
    setHandMode(enabled) {
        this.handMode = Boolean(enabled);
        this.syncToolButtons();
        this.onNavigationModeChange?.();
    }

    /** Activates or deactivates temporary Space-bar Hand navigation without losing the current tool. */
    setSpaceHandActive(active) {
        const next = Boolean(active);
        if (this.spaceHandActive === next) {
            return;
        }
        this.spaceHandActive = next;
        this.syncToolButtons();
        this.onNavigationModeChange?.();
    }

    /** Synchronizes pressed states of the Hand and Select buttons and viewport cursor attribute. */
    syncToolButtons() {
        const handActive = this.active && this.isHandActive;
        this.handTool?.setAttribute('aria-pressed', String(handActive));
        this.selectionTool.setAttribute('aria-pressed', String(!handActive && !this.placing));
        if (this.viewport) {
            if (handActive) {
                this.viewport.dataset.navigationMode = 'hand';
            } else {
                delete this.viewport.dataset.navigationMode;
            }
        }
    }

    /** Returns whether the continuous multi-stamp option is enabled in the tool options bar. */
    get isContinuousPlacement() {
        return this.optionsBar.continuous;
    }

    /** Activates or deactivates the Modeling workspace UI. */
    setActive(active) {
        this.active = active;
        if (active) {
            void this.loadCatalogForAddMenu();
        } else {
            this.closeAddMenu();
            this.assetBrowser.close();
            this.optionsBar.hide();
            this.spaceHandActive = false;
        }
        this.syncToolButtons();
        this.updatePanels();
    }

    /** Sets whether the next viewport click places an object and updates the top tool options bar. */
    setPlacing(placing, templateId = null) {
        this.placing = placing;
        if (placing) {
            this.handMode = false;
        }
        this.syncToolButtons();
        let assetId = null;
        if (placing && templateId) {
            assetId = templateId.startsWith('asset:')
                ? templateId.slice('asset:'.length)
                : (OBJECT_TEMPLATES.has(templateId) ? templateId : null);
            this.showOptionsBarForTemplate(templateId);
        } else {
            this.optionsBar.hide();
        }
        this.assetBrowser.setSelectedAsset(assetId);
        if (placing && this.mobile.matches) {
            this.assetBrowser.close();
        }
        this.updatePanels();
    }

    /** Configures and reveals the Photoshop-style tool options bar for the active placement key. */
    showOptionsBarForTemplate(templateId) {
        if (templateId.startsWith('asset:')) {
            const id = templateId.slice('asset:'.length);
            const asset = this.trail.assetCatalog.getAsset(id);
            const source = this.trail.models?.[id];
            this.optionsBar.show({
                mode: 'model',
                label: asset?.label ?? id,
                icon: asset?.icon ?? 'fa-solid fa-cube',
                defaultReceiveWind: Boolean(source?.userData?.defaultWind?.receive)
            });
            return;
        }
        if (templateId.startsWith('terrain:')) {
            const key = templateId.slice('terrain:'.length);
            const generator = TERRAIN_GENERATORS.get(key);
            this.optionsBar.show({
                mode: 'terrain',
                label: generator?.label ?? key,
                icon: 'fa-solid fa-mountain',
                defaultTerrainRadius: generator?.defaults?.radius,
                defaultTerrainStrength: generator?.defaults?.strength
            });
            return;
        }
        if (templateId.startsWith('paint:')) {
            const layer = templateId.slice('paint:'.length);
            const layerDef = TERRAIN_BRUSH_LAYERS.get(layer);
            this.optionsBar.show({
                mode: 'paint',
                label: 'Boden-Pinsel',
                icon: 'fa-solid fa-paintbrush',
                paintLayer: layerDef?.id ?? 'trail'
            });
            return;
        }
        if (OBJECT_TEMPLATES.has(templateId)) {
            const tpl = OBJECT_TEMPLATES.get(templateId);
            this.optionsBar.show({
                mode: 'marker',
                label: tpl.label,
                icon: 'fa-solid fa-location-dot'
            });
            return;
        }
        this.optionsBar.hide();
    }

    /** Synchronizes toolbar and collapsible inspector visibility across screen sizes. */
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

    /** Creates a new terrain operation at the clicked terrain-local XZ position using the options bar overrides. */
    addTerrainOperation(templateId, position) {
        const overrides = this.optionsBar.readTerrainOptions();
        const id = this.terrainOperations.add(templateId, position, overrides);
        this.terrainPanel.refresh();
        this.onTerrainEdit();
        this.selectTerrain(id, {cancelPlacement: !this.isContinuousPlacement});
        if (!this.isContinuousPlacement) {
            this.terrainPanel.rows.get(id)?.focus();
        }
    }

    /** Creates a new waypoint at the clicked world position using the options bar overrides and selects it. */
    addMarker(templateId, position) {
        const overrides = this.optionsBar.readMarkerOptions();
        const id = this.objects.add(templateId, position, null, overrides);
        this.markerPanel.refresh();
        this.selectMarker(id);
        if (!this.isContinuousPlacement) {
            this.markerPanel.rows.get(id)?.focus();
        }
    }

    /** Selects a waypoint in the inspector and updates its overview row and breadcrumb path. */
    selectMarker(id) {
        this.clearModel();
        this.terrainPanel.select();
        this.instancePanel.show();
        this.overview.updateScatterSelection();
        this.markerPanel.select(id);
        if (id) {
            this.overview.openGroup('markers');
        }
        this.syncOverview();
        this.updateSelectionHeader();
        this.inspectorOpen = id !== undefined;
        this.updatePanels();
        this.updateBreadcrumb();
        this.onMarkerEdit();
        if (id === undefined) {
            this.addTool.focus();
        }
    }

    /** Selects a terrain operation in the Modeling overview and context inspector. */
    selectTerrain(id, {cancelPlacement = true} = {}) {
        if (cancelPlacement) {
            this.onCancelPlacement?.();
        }
        this.clearModel();
        this.markerPanel.select();
        this.instancePanel.show();
        this.overview.updateScatterSelection();
        this.terrainPanel.select(id);
        this.syncOverview();
        this.updateSelectionHeader();
        this.inspectorOpen = id !== undefined;
        this.updatePanels();
        this.updateBreadcrumb();
        this.onMarkerEdit();
        if (id === undefined) {
            (this.terrainTool ?? this.addTool).focus();
        }
    }

    /** Selects a scatter placement group and optional instance ID. */
    selectInstance(assetId, id) {
        this.clearModel();
        this.markerPanel.select();
        this.terrainPanel.select();
        this.instancePanel.show(assetId, id);
        this.overview.updateScatterSelection(assetId);
        if (assetId) {
            this.overview.openGroup('scatter');
        }
        this.syncOverview();
        this.updateSelectionHeader();
        this.inspectorOpen = Boolean(assetId);
        this.updatePanels();
        this.updateBreadcrumb();
        this.onMarkerEdit();
    }

    /** Selects a placed GLB or procedural model or child node. */
    selectModel(object) {
        this.model = object;
        this.markerPanel.select();
        this.terrainPanel.select();
        this.instancePanel.show();
        this.overview.updateScatterSelection();
        const sections = object
            ? this.objectProperties.objectProperties(object, this.trail.terrain, this.trail.shared, false, this.trail.wind)
            : [];
        if (object && this.trail.props && object.parent === this.trail.props) {
            sections[0].actions = this.modelRemove;
        }
        this.modelPanel.show(sections);
        if (object) {
            this.overview.openGroup('models');
        }
        this.overview.updateModelSelection(this.model);
        this.syncOverview();
        this.updateSelectionHeader();
        this.inspectorOpen = Boolean(object);
        this.updatePanels();
        this.updateBreadcrumb();
        this.onMarkerEdit();
    }

    /** Places a clone of a loaded GLB asset onto the terrain at the clicked world position. */
    addModel(assetId, position) {
        const asset = this.trail.assetCatalog.getAsset(assetId);
        const source = this.trail.models?.[assetId];
        if (!asset || !source) {
            return;
        }
        const props = this.trail.ensurePropsGroup();
        const model = this.propsBuilder.createProp(source, asset.id, MathUtils.generateUUID());
        const options = this.optionsBar.sampleModelOptions();
        const bounds = new Box3().setFromObject(model);
        const rawHeight = bounds.max.y - bounds.min.y;
        const baseScale = rawHeight > 0 ? asset.height / rawHeight : 1;
        const scale = baseScale * options.scaleFactor;
        const anchor = bounds.getCenter(new Vector3());
        anchor.y = bounds.min.y;
        anchor.applyAxisAngle(new Vector3(0, 1, 0), options.rotationY);
        model.name = asset.label;
        model.rotation.y = options.rotationY;
        model.scale.setScalar(scale);
        model.position.copy(props.worldToLocal(position)).addScaledVector(anchor, -scale);
        if (options.receiveWind) {
            model.userData.wind = {receive: true, strength: 1};
        } else {
            delete model.userData.wind;
        }
        if (asset.id === 'nebula-cloud') {
            model.userData.nebulaCloud = {
                ...(model.userData.nebulaCloud ?? {}),
                seed: Math.floor(100 + Math.random() * 8900)
            };
        }
        props.add(model);
        this.trail.conformToTerrain?.(model);
        this.trail.syncNebulaClouds?.(props);
        this.trail.wind?.syncObjectTree(model, this.trail.shared);
        this.onModelTreeChange();
        this.refreshModelList();
        this.selectModel(model);
    }

    /** Refreshes the selected marker's live inspector fields and scene mesh after dragging. */
    refreshMarkerTransform() {
        this.markerPanel.panel.refresh();
        this.onMarkerEdit();
    }

    /** Refreshes the selected GLB model's live inspector fields and redraws after dragging. */
    refreshModelTransform() {
        if (this.model) {
            this.trail.conformToTerrain?.(this.model);
        }
        this.modelPanel.refresh();
        this.onInstanceEdit();
    }

    /** Clears active GLB model selection bindings. */
    clearModel() {
        if (this.model) {
            this.model = undefined;
            this.modelPanel.show([]);
        }
        this.overview.updateModelSelection(this.model);
    }

    /** Rebuilds the top-level Models list in the Modeling overview. */
    refreshModelList() {
        this.overview.refreshModelList(this.model);
    }

    /** Updates category counts and empty-state visibility in the Modeling overview. */
    syncOverview() {
        this.overview.syncCounts();
    }

    /** Synchronizes the context-inspector header with the currently selected element. */
    updateSelectionHeader() {
        this.selectionBreadcrumb.updateHeader({
            model: this.model,
            markerId: this.markerPanel.id,
            objects: this.objects,
            terrainId: this.terrainPanel.id,
            terrainLabel: this.terrainPanel.selectedLabel(),
            instance: this.instancePanel,
            scatterLabels: this.overview.scatterLabels
        });
    }

    /** Renders the breadcrumb trail leading from Layout groups to the active selection. */
    updateBreadcrumb() {
        this.selectionBreadcrumb.updatePath({
            trail: this.trail,
            model: this.model,
            markerId: this.markerPanel.id,
            objects: this.objects,
            groups: this.groups,
            terrainId: this.terrainPanel.id,
            terrainLabel: this.terrainPanel.selectedLabel(),
            instance: this.instancePanel
        });
    }

    /** Synchronizes group dropdowns, overview lists, and breadcrumbs when hierarchy changes in Layout. */
    syncHierarchy() {
        this.markerPanel.refresh();
        this.refreshModelList();
        this.updateSelectionHeader();
        this.updateBreadcrumb();
    }

    /** Rebuilds scatter overview rows and categorized catalog submenus in the Cube+ menu. */
    rebuildSceneCapabilities() {
        this.overview.rebuildSceneCapabilities(this.instancePanel, this.model);
    }

    /** Reloads the overview and inspector after opening a project or switching templates. */
    refresh() {
        this.rebuildSceneCapabilities();
        this.clearModel();
        this.markerPanel.refresh();
        this.terrainPanel.refresh();
        this.instancePanel.show();
        this.overview.updateScatterSelection();
        this.syncOverview();
        this.updateSelectionHeader();
        this.updateBreadcrumb();
        this.onMarkerEdit();
    }

}
