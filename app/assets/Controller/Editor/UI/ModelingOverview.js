import {OBJECT_TEMPLATES} from '../Data/Constants.js';

/**
 * Manages the Modeling inspector overview lists (models, markers, terrain, scatter),
 * category counts, active row highlights, and Cube+ catalog submenus.
 */
export class ModelingOverview {
    /**
     * @param {object} options DOM elements, data stores, and selection callbacks.
     * @param {HTMLElement} options.inspector Modeling inspector root element.
     * @param {HTMLElement} options.tools Modeling tool palette element.
     * @param {HTMLElement} options.templates Cube+ templates list container.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} options.trail Active scene.
     * @param {import('../Data/SceneObjects.js').SceneObjects} options.objects Marker store.
     * @param {import('../Terrain/TerrainOperations.js').TerrainOperations} options.terrainOperations Terrain operations store.
     * @param {(model: import('three').Object3D) => void} options.onSelectModel Selects a model row.
     * @param {(assetId: string) => void} options.onSelectScatter Selects a scatter group row.
     * @param {AbortSignal} options.signal Cleans up DOM event listeners.
     */
    constructor({
        inspector,
        tools,
        templates,
        trail,
        objects,
        terrainOperations,
        onSelectModel,
        onSelectScatter,
        signal
    }) {
        this.trail = trail;
        this.objects = objects;
        this.terrainOperations = terrainOperations;
        this.templates = templates;

        this.groups = {
            models: inspector.querySelector('[data-modeling-group="models"]'),
            markers: inspector.querySelector('[data-modeling-group="markers"]'),
            terrain: inspector.querySelector('[data-modeling-group="terrain"]'),
            scatter: inspector.querySelector('[data-modeling-group="scatter"]')
        };
        this.counts = {
            models: inspector.querySelector('[data-modeling-count="models"]'),
            markers: inspector.querySelector('[data-modeling-count="markers"]'),
            terrain: inspector.querySelector('[data-modeling-count="terrain"]'),
            scatter: inspector.querySelector('[data-modeling-count="scatter"]')
        };
        this.emptyNotice = inspector.querySelector('[data-modeling-overview-empty]');
        this.modelList = inspector.querySelector('[data-editor-model-list]');
        this.scatterList = inspector.querySelector('[data-editor-scatter-list]');

        this.optionTemplate = tools.querySelector('[data-modeling-template-option]');
        this.submenuTemplate = tools.querySelector('[data-modeling-submenu-template]');
        this.browserOptionTemplate = tools.querySelector('[data-modeling-browser-option]');

        this.modelRows = new Map();
        this.scatterRows = new Map();
        this.scatterLabels = new Map();

        this.modelList?.addEventListener('click', (event) => {
            const button = event.target.closest('[data-model-index]');
            const model = button ? this.trail.props?.children[Number(button.dataset.modelIndex)] : null;
            if (model) {
                onSelectModel(model);
            }
        }, {signal});
        this.scatterList?.addEventListener('click', (event) => {
            const button = event.target.closest('[data-scatter-asset]');
            if (button) {
                onSelectScatter(button.dataset.scatterAsset);
            }
        }, {signal});
    }

    /**
     * Expands a named overview accordion group when an item inside it is selected.
     * @param {'models' | 'markers' | 'terrain' | 'scatter'} key Overview group identifier.
     */
    openGroup(key) {
        if (this.groups[key]) {
            this.groups[key].open = true;
        }
    }

    /**
     * Rebuilds the top-level Models list in the Modeling overview (excluding internal GLB sub-meshes).
     * @param {import('three').Object3D | undefined} selectedModel Active selected model or child node.
     */
    refreshModelList(selectedModel) {
        this.modelRows = new Map();
        if (!this.modelList) {
            return;
        }
        const children = this.trail.props?.children ?? [];
        const items = children.map((model, index) => {
            const label = model.name || model.userData?.projectKey || model.type;
            const item = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.modelIndex = String(index);
            button.textContent = button.title = label;
            button.setAttribute('aria-pressed', 'false');
            this.modelRows.set(model, button);
            item.append(button);
            return item;
        });
        this.modelList.replaceChildren(...items);
        this.updateModelSelection(selectedModel);
        this.syncCounts();
    }

    /**
     * Highlights the top-level model row matching the active model or child-mesh selection.
     * @param {import('three').Object3D | undefined} selectedModel Active selected model or child node.
     */
    updateModelSelection(selectedModel) {
        let root = selectedModel ?? null;
        if (root && this.trail.props) {
            while (root.parent && root.parent !== this.trail.props) {
                root = root.parent;
            }
        }
        for (const [model, button] of this.modelRows) {
            button.setAttribute('aria-pressed', String(model === root));
        }
    }

    /**
     * Highlights the active scatter group row in the Modeling overview.
     * @param {string} [assetId] Currently selected scatter group identifier.
     */
    updateScatterSelection(assetId) {
        for (const [id, button] of this.scatterRows) {
            button.setAttribute('aria-pressed', String(id === assetId));
        }
    }

    /**
     * Updates category counts, hides empty overview groups, and toggles the empty-scene message.
     */
    syncCounts() {
        const counts = {
            models: this.trail.props?.children?.length ?? 0,
            markers: this.objects.records.size,
            terrain: this.terrainOperations.records.size,
            scatter: this.scatterRows.size
        };
        let total = 0;
        for (const [key, count] of Object.entries(counts)) {
            total += count;
            if (this.counts[key]) {
                this.counts[key].textContent = String(count);
            }
            if (this.groups[key]) {
                this.groups[key].hidden = count === 0;
            }
        }
        if (this.emptyNotice) {
            this.emptyNotice.hidden = total > 0;
        }
    }

    /**
     * Rebuilds available scatter overview rows and categorized catalog submenus in the Cube+ menu.
     * @param {import('../Panels/InstancePanel.js').InstancePanel} instancePanel Active scatter inspector panel.
     * @param {import('three').Object3D | undefined} selectedModel Active selected model or child node.
     */
    rebuildSceneCapabilities(instancePanel, selectedModel) {
        const {scatter, assetCatalog} = this.trail;
        instancePanel.world = scatter;

        const scatterGroups = scatter ? [...scatter.assets].map(([id, {group, label}]) => (
            [id, {label: group.parent === scatter.grass ? `Gras · ${label}` : label}]
        )) : [];

        this.scatterRows = new Map();
        this.scatterLabels = new Map();
        if (this.scatterList) {
            const items = scatterGroups.map(([id, {label}]) => {
                const item = document.createElement('li');
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.scatterAsset = id;
                button.textContent = button.title = label;
                button.setAttribute('aria-pressed', 'false');
                this.scatterRows.set(id, button);
                this.scatterLabels.set(id, label);
                item.append(button);
                return item;
            });
            this.scatterList.replaceChildren(...items);
        }
        this.refreshModelList(selectedModel);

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

}
