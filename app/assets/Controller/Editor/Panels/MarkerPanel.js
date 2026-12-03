import {MARKER_BADGE_MAX_LENGTH, MARKER_STYLE_LIMITS, MARKER_TEXTURES, POSITION_LIMIT} from '../Data/Constants.js';
import {PropertyPanel} from './PropertyPanel.js';

/** Displays the waypoint list and edits the currently selected waypoint, including its group assignment. */
export class MarkerPanel {

    constructor(root, sidebar, objects, groups, onSelect, onEdit, signal) {
        this.objects = objects;
        this.groups = groups;
        this.list = root.querySelector('[data-editor-marker-list]');
        this.remove = root.querySelector('[data-editor-marker-remove]').content.firstElementChild.cloneNode(true);
        this.panel = new PropertyPanel(root.querySelector('[data-editor-marker-properties]'), sidebar, () => {
            const button = this.rows.get(this.id);
            const record = objects.records.get(this.id);
            if (button && record) {
                button.textContent = button.title = record.name;
            }
            onEdit();
        }, signal);
        this.refresh();

        this.list.addEventListener('click', (event) => {
            const button = event.target.closest('[data-marker-id]');
            if (button) {
                onSelect(button.dataset.markerId);
            }
        }, {signal});
        this.remove.querySelector('button').addEventListener('click', () => {
            const ids = [...this.rows.keys()];
            const index = ids.indexOf(this.id);
            this.objects.records.delete(this.id);
            this.refresh();
            const next = ids[index + 1] ?? ids[index - 1];
            onSelect(next);
            this.rows.get(next)?.focus();
        }, {signal});
    }

    /**
     * Rebuilds the list after adding, removing, renaming, or importing waypoints.
     */
    refresh() {
        this.rows = new Map();
        const items = [];
        for (const {id, name} of this.objects.records.values()) {
            const item = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.markerId = id;
            button.textContent = button.title = name;
            button.setAttribute('aria-pressed', 'false');
            this.rows.set(id, button);
            item.append(button);
            items.push(item);
        }
        this.list.replaceChildren(...items);
        this.select(this.rows.has(this.id) ? this.id : undefined);
    }

    /**
     * Selects a marker to inspect, or clears selection when id is undefined.
     */
    select(id) {
        this.rows.get(this.id)?.setAttribute('aria-pressed', 'false');
        this.id = id;
        this.rows.get(id)?.setAttribute('aria-pressed', 'true');
        const marker = this.objects.records.get(id);
        this.panel.show(marker ? [
            {label: 'Einzelne Wegmarke', open: true, fields: this.fields(marker), actions: this.remove},
            {label: 'Material und Licht', open: true, fields: this.styleFields(marker.style)}
        ] : []);
    }

    /**
     * Builds editable fields for the waypoint's name, group assignment, position, and click target.
     */
    fields(marker) {
        return [
            {
                label: 'Name', type: 'text', required: true,
                read: () => marker.name,
                write: (value) => { marker.name = value.trim() || marker.name; }
            },
            {
                label: 'Beschriftung',
                type: 'text',
                maxLength: MARKER_BADGE_MAX_LENGTH,
                placeholder: 'Leer = kein Text',
                read: () => marker.badge ?? '',
                write: (value) => {
                    marker.badge = value.trim().slice(0, MARKER_BADGE_MAX_LENGTH);
                }
            },
            {
                label: 'Gruppe', type: 'select', refresh: true,
                options: () => [
                    {value: '', label: 'Keine Gruppe'},
                    ...(this.groups ? this.groups.getOptions() : [])
                ],
                read: () => (marker.groupId && this.groups?.nodes.has(marker.groupId)) ? marker.groupId : '',
                write: (value) => {
                    marker.groupId = value || null;
                }
            },
            ...['X', 'Y', 'Z'].map((axis, index) => ({
                label: `Position ${axis}`, type: 'number', min: -POSITION_LIMIT, max: POSITION_LIMIT,
                read: () => marker.position[index],
                write: (value) => { marker.position[index] = value; }
            })),
            {
                label: 'Klickziel (Abschnitt-ID)', type: 'text', pattern: '#?[^\\s#]+',
                read: () => marker.action?.target ?? '',
                write: (value) => {
                    const target = value.replace(/^#/, '');
                    marker.action = target ? {type: 'section', target} : null;
                }
            }
        ];
    }

    /**
     * Builds editable 3D material and lighting fields for a waypoint.
     */
    styleFields(style) {
        const field = (key, label, type, settings = {}) => ({
            label, type, ...settings,
            read: () => style[key], write: (value) => { style[key] = value; }
        });
        const number = (key, label) => {
            const [min, max] = MARKER_STYLE_LIMITS[key];
            return field(key, label, 'number', {min, max});
        };
        return [
            number('size', 'Größe'),
            field('color', 'Füllfarbe', 'color'),
            field('texture', 'Textur', 'select', {
                options: () => [...MARKER_TEXTURES].map(([value, label]) => ({value, label}))
            }),
            number('roughness', 'Rauheit'),
            field('emissive', 'Rahmen- & Leuchtfarbe', 'color'),
            number('glow', 'Leuchtstärke'),
            field('castShadow', 'Schatten werfen', 'checkbox'),
            field('receiveShadow', 'Schatten empfangen', 'checkbox')
        ];
    }

}
