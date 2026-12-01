import {TERRAIN_FIELD_LIMITS, TERRAIN_GENERATORS} from '../Data/Constants.js';
import {PropertyPanel} from './PropertyPanel.js';

/** Displays procedural terrain operations and edits the currently selected entry. */
export class TerrainPanel {
    /**
     * @param {HTMLElement} root Modeling inspector.
     * @param {HTMLElement} sidebar Sidebar containing the shared property templates.
     * @param {import('../Terrain/TerrainOperations.js').TerrainOperations} terrain Live terrain operations.
     * @param {(id?: string) => void} onSelect Selects a terrain operation in Modeling.
     * @param {() => void} onEdit Rebuilds the terrain heights and requests a redraw.
     * @param {AbortSignal} signal Removes event listeners when the editor closes.
     */
    constructor(root, sidebar, terrain, onSelect, onEdit, signal) {
        this.terrain = terrain;
        this.section = root.querySelector('[data-editor-terrain-section]');
        this.templateSelect = root.querySelector('[data-editor-terrain-template]');
        this.addButton = root.querySelector('[data-editor-terrain-add]');
        this.list = root.querySelector('[data-editor-terrain-list]');
        this.remove = root.querySelector('[data-editor-terrain-remove]').content.firstElementChild.cloneNode(true);
        this.templateSelect.replaceChildren(
            ...[...TERRAIN_GENERATORS].map(([key, {label}]) => new Option(label, key))
        );
        this.panel = new PropertyPanel(root.querySelector('[data-editor-terrain-properties]'), sidebar, onEdit, signal);
        this.refresh();

        this.addButton.addEventListener('click', () => {
            const id = this.terrain.add(this.templateSelect.value);
            this.id = id;
            this.refresh();
            onEdit();
            onSelect(id);
            this.rows.get(id)?.focus();
        }, {signal});
        this.list.addEventListener('click', (event) => {
            const button = event.target.closest('[data-terrain-id]');
            if (button) {
                onSelect(button.dataset.terrainId);
            }
        }, {signal});
        this.remove.querySelector('button').addEventListener('click', () => {
            const ids = [...this.rows.keys()];
            const index = ids.indexOf(this.id);
            this.terrain.records.delete(this.id);
            const next = ids[index + 1] ?? ids[index - 1];
            this.id = next;
            this.refresh();
            onEdit();
            onSelect(next);
            (this.rows.get(next) ?? this.addButton).focus();
        }, {signal});
    }

    /** Rebuilds the entry list after adding, removing, or importing terrain operations. */
    refresh() {
        this.rows = new Map();
        this.labels = new Map();
        const items = [];
        let index = 0;
        for (const operation of this.terrain.records.values()) {
            const label = `${TERRAIN_GENERATORS.get(operation.type).label} #${++index}`;
            const item = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.terrainId = operation.id;
            button.textContent = button.title = label;
            button.setAttribute('aria-pressed', 'false');
            this.rows.set(operation.id, button);
            this.labels.set(operation.id, label);
            item.append(button);
            items.push(item);
        }
        this.list.replaceChildren(...items);
        this.select(this.rows.has(this.id) ? this.id : undefined);
    }

    /** @param {string} [id] Operation to inspect, or undefined to clear selection. */
    select(id) {
        this.rows.get(this.id)?.setAttribute('aria-pressed', 'false');
        this.id = this.rows.has(id) ? id : undefined;
        this.rows.get(this.id)?.setAttribute('aria-pressed', 'true');
        const operation = this.terrain.records.get(this.id);
        if (operation) {
            this.section.open = true;
        }
        this.panel.show(operation ? [{
            label: this.labels.get(this.id),
            open: true,
            fields: this.fields(operation),
            actions: this.remove
        }] : []);
    }

    /** @returns {string | undefined} Display label of the selected terrain operation. */
    selectedLabel() {
        return this.labels.get(this.id);
    }

    /**
     * @param {import('../Terrain/TerrainOperations.js').GaussianHillOperation} operation Live terrain operation.
     * @returns {import('./PropertyPanel.js').PropertyField[]} Editable fields for X, Z, radius, and strength.
     */
    fields(operation) {
        const field = (key, label) => {
            const [min, max] = TERRAIN_FIELD_LIMITS[key];
            return {
                label, type: 'number', min, max,
                read: () => operation[key],
                write: (value) => { operation[key] = value === 0 ? 0 : value; }
            };
        };
        return [
            field('x', 'X'),
            field('z', 'Z'),
            field('radius', 'Radius'),
            field('strength', 'Stärke')
        ];
    }
}
