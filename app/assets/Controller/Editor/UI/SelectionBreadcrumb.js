/**
 * Renders the Modeling inspector selection header and interactive breadcrumb navigation
 * leading back to parent groups in the Layout workspace.
 */
export class SelectionBreadcrumb {
    /** @type {Array<{label: string, object?: import('three').Object3D}>} */
    path = [];

    /**
     * @param {object} options DOM elements and reveal callback.
     * @param {HTMLElement} options.inspector Modeling inspector root element.
     * @param {(object: import('three').Object3D) => void} options.onReveal Reveals a parent object in Layout.
     * @param {AbortSignal} options.signal Cleans up DOM event listeners.
     */
    constructor({inspector, onReveal, signal}) {
        this.breadcrumb = inspector.querySelector('[data-modeling-breadcrumb]');
        this.selectionHeader = inspector.querySelector('[data-modeling-selection-header]');
        this.selectionType = inspector.querySelector('[data-modeling-selection-type]');
        this.selectionTitle = inspector.querySelector('[data-modeling-selection-title]');
        this.selectionEmpty = inspector.querySelector('[data-modeling-selection-empty]');

        this.breadcrumb.addEventListener('click', (event) => {
            const button = event.target.closest('[data-modeling-path-index]');
            if (button) {
                onReveal(this.path[Number(button.dataset.modelingPathIndex)].object);
            }
        }, {signal});
    }

    /**
     * Synchronizes the context-inspector header and empty hint with the currently selected element.
     * @param {object} state Current Modeling selection state.
     * @param {import('three').Object3D | undefined} state.model Selected GLB or procedural model.
     * @param {string | undefined} state.markerId Selected marker ID.
     * @param {import('../Data/SceneObjects.js').SceneObjects} state.objects Marker store.
     * @param {string | undefined} state.terrainId Selected terrain operation ID.
     * @param {string | null | undefined} state.terrainLabel Display label for selected terrain operation.
     * @param {{placementAsset?: string, id?: string, ids: string[]}} state.instance Selected scatter state.
     * @param {Map<string, string>} state.scatterLabels Display labels by scatter asset ID.
     */
    updateHeader({model, markerId, objects, terrainId, terrainLabel, instance, scatterLabels}) {
        let type = '';
        let title = '';
        if (model) {
            type = 'Modell';
            title = model.name || model.userData?.projectKey || model.type;
        } else if (markerId) {
            const marker = objects.records.get(markerId);
            if (marker) {
                type = 'Wegmarke';
                title = marker.badge ? `${marker.badge} · ${marker.name}` : marker.name;
            }
        } else if (terrainId) {
            type = 'Gelände';
            title = terrainLabel ?? '';
        } else if (instance?.placementAsset) {
            const {placementAsset, id, ids} = instance;
            const groupLabel = scatterLabels.get(placementAsset) ?? placementAsset;
            type = 'Streuobjekt';
            title = id ? `${groupLabel} #${ids.indexOf(id) + 1}` : groupLabel;
        }

        const hasSelection = Boolean(type);
        if (this.selectionHeader) {
            this.selectionHeader.hidden = !hasSelection;
        }
        if (this.selectionType) {
            this.selectionType.textContent = type;
        }
        if (this.selectionTitle) {
            this.selectionTitle.textContent = title;
            this.selectionTitle.title = title;
        }
        if (this.selectionEmpty) {
            this.selectionEmpty.hidden = hasSelection;
        }
    }

    /**
     * Renders the breadcrumb trail leading from Layout groups to the active selection.
     * @param {object} state Current Modeling selection and scene hierarchy references.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} state.trail Active scene.
     * @param {import('three').Object3D | undefined} state.model Selected model node.
     * @param {string | undefined} state.markerId Selected marker ID.
     * @param {import('../Data/SceneObjects.js').SceneObjects} state.objects Marker store.
     * @param {import('../Data/SceneGroups.js').SceneGroups | null} state.groups Custom scene groups.
     * @param {string | undefined} state.terrainId Selected terrain operation ID.
     * @param {string | null | undefined} state.terrainLabel Label for the selected terrain operation.
     * @param {{placementAsset?: string, id?: string, ids: string[]}} state.instance Selected scatter state.
     */
    updatePath({trail, model, markerId, objects, groups, terrainId, terrainLabel, instance}) {
        const {scatter, props} = trail;
        const {placementAsset, id, ids} = instance;
        const path = [];
        const addObject = (object) => path.push({label: object.name || object.type, object});

        if (model && props) {
            let root = model;
            while (root.parent && root.parent !== props) {
                root = root.parent;
            }
            addObject(props);
            if (root !== model) {
                addObject(root);
            }
            addObject(model);
        } else if (placementAsset && scatter?.assets.has(placementAsset)) {
            const {group} = scatter.assets.get(placementAsset);
            if (group.parent === scatter.grass) {
                addObject(scatter.grass);
            }
            addObject(group);
            if (id) {
                path.push({label: `#${ids.indexOf(id) + 1}`});
            }
        } else if (markerId) {
            const marker = objects.records.get(markerId);
            if (marker) {
                for (const groupNode of groups?.getGroupChain(marker.groupId) ?? []) {
                    addObject(groupNode);
                }
                path.push({label: marker.name});
            }
        } else if (terrainId && trail.terrain) {
            addObject(trail.terrain.parent);
            addObject(trail.terrain);
            path.push({label: terrainLabel});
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

}
