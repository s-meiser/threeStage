import {Color, MathUtils} from 'three';
import {
    AXES_UPPER,
    FLOAT_LIMIT,
    MATERIAL_FLAGS,
    MATERIAL_LABELS,
    MATERIAL_NUMBERS,
    TEXTURE_SLOTS
} from '../Data/Constants.js';
import {PropertyPanel} from './PropertyPanel.js';

/** Edits the placement record selected by asset and instance number or by viewport picking. */
export class InstancePanel {
    /**
     * @param {HTMLElement} root Modeling inspector containing the placement controls.
     * @param {HTMLElement} sidebar Sidebar containing the shared property templates.
     * @param {import('../World/ScatterWorld.js').ScatterWorld} world Live placement data.
     * @param {() => void} onEdit Requests a redraw.
     * @param {() => void} onSelectionChange Requests a redraw of the selection outline.
     * @param {AbortSignal} signal Removes UI listeners on disconnect.
     */
    constructor(root, sidebar, world, onEdit, onSelectionChange, signal) {
        this.world = world;
        this.onSelectionChange = onSelectionChange;
        this.root = root.querySelector('[data-editor-instance-panel]');
        this.textureControls = this.root.querySelector('[data-editor-texture-controls]');
        this.empty = this.root.querySelector('[data-editor-instance-empty]');
        this.status = this.root.querySelector('[data-editor-texture-status]');
        this.panel = new PropertyPanel(this.root.querySelector('[data-editor-instance-properties]'), sidebar, onEdit, signal);
        this.tint = new Color();
        const removeTemplate = root.querySelector('[data-editor-instance-remove-template]');
        this.removeControls = removeTemplate.content.firstElementChild.cloneNode(true);
        this.removeControls.querySelector('[data-editor-instance-remove]').addEventListener('click', () => {
            const index = this.ids.indexOf(this.id);
            // e.g. this.id => cover_dense-3
            this.world.remove(this.id);
            const next = this.ids[index + 1] ?? this.ids[index - 1];
            this.show(this.placementAsset, next);
            onEdit();
        }, {signal});
        this.textureControls.querySelector('[data-editor-instance-texture]').addEventListener('change', (event) => {
            void this.importImage(event.target, signal);
        }, {signal});
    }

    /**
     * Opens controls for a placement group, preserving the selected ID if it still exists.
     * @param {string} [assetId] Asset whose instances can be inspected.
     * @param {string} [id] Placement selected by viewport picking.
     */
    show(assetId, id = this.id) {
        this.root.hidden = !assetId;
        this.placementAsset = assetId;
        this.asset = this.world?.assets.get(assetId);
        this.groupMaterial = false;
        this.ids = this.asset ? [...this.asset.ids] : [];
        this.setSelection(this.asset?.ids.has(id) ? id : this.ids[0]);
        this.textureControls.hidden = !this.id;
        this.empty.hidden = Boolean(this.id);
        this.status.textContent = '';
        this.panel.show(this.id ? this.properties() : []);
    }

    /**
     * Selects a placement by its stable ID and schedules the outline update.
     * @param {string} [id] Placement ID, or undefined to clear the selection.
     */
    setSelection(id) {
        if (id !== this.id) {
            this.id = id;
            this.onSelectionChange();
        }
    }

    /** @returns {import('../Data/PlacementDocument.js').Placement} Selected placement. */
    get placement() {
        return this.world?.placements.get(this.id);
    }

    /** @returns {import('./PropertyPanel.js').PropertySection[]} Editable placement and material fields. */
    properties() {
        const fields = [
            {
                label: `Instanz (1–${this.ids.length})`, type: 'number', min: 1, max: this.ids.length, step: 1,
                refresh: true, contextOnly: true,
                read: () => this.ids.indexOf(this.id) + 1,
                write: (value) => {
                    this.setSelection(this.ids[value - 1]);
                    this.groupMaterial = false;
                }
            },
            ...this.coordinates('position', 'Position'),
            ...this.coordinates('rotation', 'Drehung'),
            ...this.coordinates('scale', 'Skalierung'),
            {
                label: 'Instanzfarbe', type: 'color',
                read: () => `#${this.tint.fromArray(this.placement.color).getHexString()}`,
                write: (value) => {
                    this.placement.color = this.tint.set(value).toArray();
                    this.world.update(this.placement, true);
                }
            }
        ];
        const material = [
            {
                label: 'Bearbeiten', type: 'select', refresh: true, contextOnly: true,
                options: () => [
                    {value: 'instance', label: 'Einzelinstanz'},
                    {value: 'group', label: 'Gruppenmaterial'}
                ],
                read: () => this.groupMaterial ? 'group' : 'instance',
                write: (value) => { this.groupMaterial = value === 'group'; }
            },
            {
                label: 'Materialvariante', type: 'select', refresh: true,
                options: () => [
                    {value: '', label: this.groupMaterial ? 'Asset-Material' : 'Gruppenmaterial'},
                    ...[...this.world.materials.values()].filter(({asset}) => asset === this.placementAsset)
                        .map(({id, name}) => ({value: id, label: name}))
                ],
                read: () => (this.groupMaterial ? this.asset.materialId : this.placement.material) ?? '',
                write: (value) => this.world.assignMaterial(this.placement, value || null, this.groupMaterial)
            },
            this.materialField('name', 'Materialname', 'text', {required: true}),
            this.materialField('color', 'Farbe', 'color'),
            this.materialField('emissive', 'Leuchtfarbe', 'color'),
            ...Object.entries(MATERIAL_NUMBERS).map(([key, [min, max]]) => (
                this.materialField(key, MATERIAL_LABELS[key], 'number', {min, max: Math.min(max, FLOAT_LIMIT)})
            )),
            ...MATERIAL_FLAGS.map((key) => this.materialField(key, MATERIAL_LABELS[key], 'checkbox'))
        ];
        return [
            {label: 'Einzelinstanz', open: true, fields, actions: this.removeControls},
            {label: 'Instanzmaterial', fields: material},
            ...TEXTURE_SLOTS.map((slot) => this.textureProperties(slot))
        ];
    }

    /**
     * Builds local XYZ fields backed by the selected placement's transform.
     * @param {'position' | 'rotation' | 'scale'} key Transform component.
     * @param {string} label Display label.
     * @returns {import('./PropertyPanel.js').PropertyField[]}
     */
    coordinates(key, label) {
        const rotation = key === 'rotation';
        return AXES_UPPER.map((axis, index) => ({
            label: `${label} ${axis}${rotation ? ' (°)' : ''}`, type: 'number',
            min: key === 'scale' ? .00001 : -FLOAT_LIMIT, max: FLOAT_LIMIT,
            read: () => rotation ? MathUtils.radToDeg(this.placement[key][index]) : this.placement[key][index],
            write: (value) => {
                this.placement[key][index] = rotation ? MathUtils.degToRad(value) : value;
                this.world.update(this.placement);
            }
        }));
    }

    /**
     * Binds a material field to a copy-on-write variant.
     * @param {string} key Material property.
     * @param {string} label Display label.
     * @param {import('./PropertyPanel.js').PropertyField['type']} type Input type.
     * @param {object} [options] Extra input settings.
     * @returns {import('./PropertyPanel.js').PropertyField}
     */
    materialField(key, label, type, options) {
        return {
            label, type, ...options, refresh: true,
            read: () => this.world.materialFor(this.placement, this.groupMaterial)[key],
            write: (value) => this.world.editMaterial(this.placement, (settings) => {
                settings[key] = type === 'text' ? value.trim() || settings[key] : value;
            }, this.groupMaterial)
        };
    }

    /**
     * Builds controls for an individual material's image and UV transform.
     * @param {'map' | 'emissiveMap'} slot Texture slot.
     * @returns {import('./PropertyPanel.js').PropertySection}
     */
    textureProperties(slot) {
        const current = () => this.world.materialFor(this.placement, this.groupMaterial)[slot];
        const change = (edit) => this.world.editMaterial(this.placement, (settings) => edit(settings[slot]), this.groupMaterial);
        const fields = [{
            label: 'Bild', type: 'select', refresh: true,
            options: () => [
                ...(this.asset.material[slot] ? [{value: 'base', label: 'Asset-Textur'}] : []),
                {value: '', label: 'Ohne Bild'},
                ...[...this.world.images.values()].map(({id, name}) => ({value: id, label: name}))
            ],
            read: () => current().source ?? '',
            write: (value) => change((settings) => { settings.source = value || null; })
        }];
        for (const [key, label] of [['repeat', 'Wiederholung'], ['offset', 'Versatz'], ['center', 'Drehzentrum']]) {
            for (const index of [0, 1]) {
                fields.push({
                    label: `${label} ${AXES_UPPER[index]}`, type: 'number', min: -FLOAT_LIMIT, max: FLOAT_LIMIT, refresh: true,
                    read: () => current()[key][index],
                    write: (value) => change((settings) => { settings[key][index] = value; })
                });
            }
        }
        fields.push({
            label: 'Drehung (°)', type: 'number', min: -FLOAT_LIMIT, max: FLOAT_LIMIT, refresh: true,
            read: () => MathUtils.radToDeg(current().rotation),
            write: (value) => change((settings) => { settings.rotation = MathUtils.degToRad(value); })
        });
        return {label: slot === 'map' ? 'Farbtextur' : 'Leuchttextur', fields};
    }

    /**
     * Decodes a local image and makes it available in both texture slots.
     * @param {HTMLInputElement} input File picker.
     * @param {AbortSignal} signal Prevents UI updates after disconnect.
     * @returns {Promise<void>}
     */
    async importImage(input, signal) {
        const [file] = input.files;
        input.value = '';
        if (!file) {
            return;
        }
        this.status.textContent = '';
        try {
            const data = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(new Error('Die Bilddatei konnte nicht gelesen werden.'));
                reader.readAsDataURL(file);
            });
            if (!signal.aborted && await this.world.addImage(file.name, data)) {
                this.panel.refresh();
                this.status.textContent = 'Bild ist unter Farbtextur und Leuchttextur auswählbar.';
            }
        } catch (error) {
            if (!signal.aborted) {
                this.status.textContent = error.message;
            }
        }
    }
}
