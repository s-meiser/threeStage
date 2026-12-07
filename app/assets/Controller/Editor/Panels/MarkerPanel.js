import {MathUtils} from 'three';
import {
    AXES_UPPER,
    INTERACTION_ACTIONS,
    MARKER_BADGE_MAX_LENGTH,
    MARKER_STYLE_LIMITS,
    MARKER_TEXTURES,
    POSITION_LIMIT
} from '../Data/Constants.js';
import {PropertyPanel} from './PropertyPanel.js';

/** Displays the waypoint list and edits the currently selected waypoint, including its group assignment. */
export class MarkerPanel {

    constructor(root, sidebar, objects, groups, onSelect, onEdit, signal) {
        this.objects = objects;
        this.groups = groups;
        /** @type {Map<string, boolean>} */
        this.uniformScale = new Map();
        this.list = root.querySelector('[data-editor-marker-list]');
        this.remove = root.querySelector('[data-editor-marker-remove]').content.firstElementChild.cloneNode(true);
        this.panel = new PropertyPanel(root.querySelector('[data-editor-marker-properties]'), sidebar, () => {
            const button = this.rows.get(this.id);
            const record = objects.records.get(this.id);
            if (button && record) {
                this.renderRowContent(button, record);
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
     * Renders the badge pill (when set) and display name inside a waypoint overview row button.
     * @param {HTMLButtonElement} button Target row button.
     * @param {import('../Data/SceneObjects.js').Marker} record Waypoint data.
     */
    renderRowContent(button, record) {
        const badgeText = (record.badge ?? '').trim();
        button.title = badgeText ? `${badgeText} · ${record.name}` : record.name;
        const label = document.createElement('span');
        label.className = 'editor-modeling-overview__item-name';
        label.textContent = record.name;
        if (badgeText) {
            const badge = document.createElement('span');
            badge.className = 'editor-modeling-overview__item-badge';
            badge.textContent = badgeText;
            button.replaceChildren(badge, label);
        } else {
            button.replaceChildren(label);
        }
    }

    /**
     * Rebuilds the list after adding, removing, renaming, or importing waypoints.
     */
    refresh() {
        this.rows = new Map();
        const items = [];
        for (const record of this.objects.records.values()) {
            const item = document.createElement('li');
            const button = document.createElement('button');
            button.type = 'button';
            button.dataset.markerId = record.id;
            this.renderRowContent(button, record);
            button.setAttribute('aria-pressed', 'false');
            this.rows.set(record.id, button);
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
            {label: 'Transformation', open: true, fields: this.transformFields(marker)},
            {label: 'Interaktion', open: Boolean(marker.action), fields: this.interactionFields(marker)},
            {label: 'Material und Licht', open: false, fields: this.styleFields(marker.style)}
        ] : []);
    }

    /**
     * Builds editable fields for the waypoint's name, badge text, and group assignment.
     * @param {import('../Data/SceneObjects.js').Marker} marker Selected waypoint record.
     * @returns {Array<object>}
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
            }
        ];
    }

    /**
     * Builds position, rotation (degrees), scale, and camera-facing controls for a single waypoint.
     * @param {import('../Data/SceneObjects.js').Marker} marker Selected waypoint record.
     * @returns {Array<object>}
     */
    transformFields(marker) {
        marker.rotation ??= [0, 0, 0];
        marker.scale ??= [1, 1, 1];
        return [
            ...AXES_UPPER.map((axis, index) => ({
                label: `Position ${axis}`, type: 'number', min: -POSITION_LIMIT, max: POSITION_LIMIT,
                read: () => marker.position[index],
                write: (value) => { marker.position[index] = value; }
            })),
            ...AXES_UPPER.map((axis, index) => ({
                label: `Drehung ${axis} (°)`, type: 'number',
                read: () => MathUtils.radToDeg(marker.rotation[index] ?? 0),
                write: (value) => { marker.rotation[index] = MathUtils.degToRad(value); }
            })),
            {
                label: 'Gemeinsam skalieren', type: 'checkbox', contextOnly: true,
                read: () => this.uniformScale.get(marker.id) ?? true,
                write: (value) => { this.uniformScale.set(marker.id, Boolean(value)); }
            },
            ...AXES_UPPER.map((axis, index) => ({
                label: `Skalierung ${axis}`, type: 'number', min: .01, max: POSITION_LIMIT, refresh: true,
                read: () => marker.scale[index] ?? 1,
                write: (value) => {
                    const uniform = this.uniformScale.get(marker.id) ?? true;
                    if (uniform) {
                        const previous = marker.scale[index] ?? 1;
                        if (previous > 0) {
                            const factor = value / previous;
                            for (let i = 0; i < 3; i += 1) {
                                marker.scale[i] = i === index
                                    ? value
                                    : Math.max(.01, (marker.scale[i] ?? 1) * factor);
                            }
                        } else {
                            marker.scale = [value, value, value];
                        }
                    } else {
                        marker.scale[index] = value;
                    }
                }
            })),
            {
                label: 'Zur Kamera ausrichten', type: 'checkbox',
                read: () => Boolean(marker.billboard),
                write: (value) => { marker.billboard = Boolean(value); }
            }
        ];
    }

    /**
     * Builds declarative runtime click-action fields for a waypoint.
     * @param {import('../Data/SceneObjects.js').Marker} marker Selected waypoint record.
     * @returns {Array<object>}
     */
    interactionFields(marker) {
        return [
            {
                label: 'Aktion', type: 'select', refresh: true,
                options: () => [
                    {value: '', label: 'Keine'},
                    ...[...INTERACTION_ACTIONS].map(([value, label]) => ({value, label}))
                ],
                read: () => marker.action?.type ?? '',
                write: (value) => {
                    if (!value) {
                        marker.action = null;
                    } else {
                        marker.action = {
                            type: value,
                            target: marker.action?.target ?? '',
                            label: marker.action?.label ?? ''
                        };
                    }
                }
            },
            {
                label: 'Ziel', type: 'text', placeholder: 'z. B. projekte, https://… oder Event', refresh: true,
                read: () => marker.action?.target ?? '',
                write: (value) => {
                    const type = marker.action?.type ?? 'section';
                    const target = type === 'section' ? value.trim().replace(/^#/, '') : value.trim();
                    if (!target && !marker.action?.type) {
                        marker.action = null;
                    } else {
                        marker.action = {
                            type,
                            target,
                            label: marker.action?.label ?? ''
                        };
                    }
                }
            },
            {
                label: 'Tooltip / Label', type: 'text', placeholder: 'Hover-Text / Barrierefreiheit',
                read: () => marker.action?.label ?? '',
                write: (value) => {
                    const label = value.trim();
                    if (!marker.action && !label) {
                        return;
                    }
                    marker.action = {
                        type: marker.action?.type ?? 'section',
                        target: marker.action?.target ?? '',
                        label
                    };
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
