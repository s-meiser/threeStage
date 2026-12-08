import {MathUtils} from 'three';
import {
    DOCUMENT_VERSION,
    INTERACTION_ACTIONS,
    MARKER_BADGE_MAX_LENGTH,
    MARKER_STYLE,
    MARKER_STYLE_LIMITS,
    MARKER_TEXTURES,
    OBJECT_TEMPLATES,
    POSITION_LIMIT
} from './Constants.js';

/**
 * @typedef {object} MarkerAction
 * @property {'section' | 'url' | 'event'} type Declarative runtime action kind.
 * @property {string} target Target identifier (section ID, URL, or custom event name).
 * @property {string} label Optional human-readable tooltip / aria-label text.
 */

/**
 * @typedef {object} Marker
 * @property {string} id Stable object ID.
 * @property {'marker'} type Editor object type.
 * @property {string} name Display name.
 * @property {string} badge Optional short label displayed on the 3D pin (empty hides text).
 * @property {string | null} groupId Assigned custom group ID, or null for root level.
 * @property {number[]} position Local/world coordinates in XYZ order.
 * @property {number[]} rotation Euler rotation in radians [x, y, z].
 * @property {number[]} scale Non-uniform scale factors [x, y, z].
 * @property {boolean} billboard Whether the 3D pin rotates around Y to face the camera.
 * @property {boolean} locked Whether the marker is locked against 3D viewport selection and dragging.
 * @property {MarkerAction | null} action Optional declarative click interaction.
 * @property {typeof MARKER_STYLE} style Size and appearance of the 3D marker.
 */

export class SceneObjects {

    constructor() {
        /** @type {Map<string, Marker>} */
        this.records = new Map();
        this.counter = 0;
    }

    /**
     * Adds a new object with the defaults of the selected template and optional pre-placement overrides.
     * @param {string} templateId Template key from OBJECT_TEMPLATES.
     * @param {import('three').Vector3} point Target world position.
     * @param {string | null} [groupId=null] Optional parent group ID.
     * @param {{scale?: number, rotationY?: number, billboard?: boolean} | null} [overrides=null] Pre-placement overrides.
     * @returns {string}
     */
    add(templateId, point, groupId = null, overrides = null) {
        const {type, name, style} = OBJECT_TEMPLATES.get(templateId);
        const id = MathUtils.generateUUID();
        const count = ++this.counter;
        const label = `${name} ${count}`;
        const scale = Number.isFinite(overrides?.scale) ? MathUtils.clamp(overrides.scale, 0.05, POSITION_LIMIT) : 1;
        const rotationY = Number.isFinite(overrides?.rotationY) ? overrides.rotationY : 0;
        const billboard = Boolean(overrides?.billboard);
        this.records.set(id, {
            id,
            type,
            name: label,
            badge: String(count).padStart(2, '0'),
            groupId,
            position: point.toArray(),
            rotation: [0, rotationY, 0],
            scale: [scale, scale, scale],
            billboard,
            locked: false,
            action: null,
            style: {...style}
        });
        return id;
    }

    /**
     * Replaces all live marker records with validated objects from an opened project.
     */
    replace(records) {
        this.records = new Map(records.map((record) => [record.id, record]));
    }

    /**
     * Clears or updates groupId references when a custom group is deleted.
     */
    clearGroupReferences(removedGroupIds, fallbackGroupId = null) {
        const removed = new Set(removedGroupIds);
        for (const record of this.records.values()) {
            if (record.groupId && removed.has(record.groupId)) {
                record.groupId = fallbackGroupId;
            }
        }
    }

    /**
     * Returns serializable editor object data, omitting incomplete action drafts.
     */
    toDocument() {
        const objects = [...this.records.values()].map((record) => {
            const action = record.action?.target?.trim()
                ? {
                    type: record.action.type,
                    target: record.action.type === 'section'
                        ? record.action.target.trim().replace(/^#/, '')
                        : record.action.target.trim(),
                    label: (record.action.label ?? '').trim()
                }
                : null;
            return {...record, action};
        });
        return {version: DOCUMENT_VERSION, objects};
    }

    /**
     * Validates editor data before replacing the current scene markers.
     */
    readSceneObjects(document) {
        if (document === undefined) {
            return [];
        }
        if (!document || typeof document !== 'object' || Array.isArray(document) || document.version !== DOCUMENT_VERSION) {
            throw new Error('Die Datei enthält keine unterstützten Editorobjekte.');
        }
        if (document.objects === undefined && (document.terrain !== undefined || document.groups !== undefined)) {
            return [];
        }
        if (!Array.isArray(document.objects)) {
            throw new Error('Die Datei enthält keine unterstützten Editorobjekte.');
        }
        const ids = new Set();
        return document.objects.map((object) => {
            if (object?.type !== 'marker' || typeof object.id !== 'string' || !object.id.trim() || ids.has(object.id)
                || typeof object.name !== 'string' || !object.name.trim()
                || (object.badge != null && (typeof object.badge !== 'string'
                    || object.badge.trim().length > MARKER_BADGE_MAX_LENGTH))
                || (object.groupId != null && typeof object.groupId !== 'string')
                || !this.isVector3(object.position, POSITION_LIMIT)
                || (object.rotation !== undefined && !this.isVector3(object.rotation, POSITION_LIMIT))
                || (object.scale !== undefined && (!this.isVector3(object.scale, POSITION_LIMIT)
                    || object.scale.some((value) => value <= 0)))
                || (object.billboard !== undefined && typeof object.billboard !== 'boolean')
                || (object.locked !== undefined && typeof object.locked !== 'boolean')) {
                throw new Error('Die Datei enthält ungültige oder doppelte Wegmarken.');
            }
            const action = this.readMarkerAction(object.action);
            ids.add(object.id);
            const {id, type, name, badge, groupId, position, rotation, scale, billboard, locked} = object;
            return {
                id,
                type,
                name,
                badge: typeof badge === 'string' ? badge.trim() : '',
                groupId: groupId ?? null,
                position: [...position],
                rotation: rotation ? [...rotation] : [0, 0, 0],
                scale: scale ? [...scale] : [1, 1, 1],
                billboard: Boolean(billboard),
                locked: Boolean(locked),
                action,
                style: this.readMarkerStyle(object.style)
            };
        });
    }

    /**
     * Checks whether a value is a finite 3-element numeric vector within the given bound.
     * @param {unknown} value Candidate vector.
     * @param {number} limit Maximum allowed absolute component value.
     * @returns {boolean}
     */
    isVector3(value, limit) {
        return Array.isArray(value) && value.length === 3
            && value.every((entry) => Number.isFinite(entry) && Math.abs(entry) <= limit);
    }

    /**
     * Validates and normalizes an optional declarative marker click action.
     * @param {unknown} action Raw action payload from JSON.
     * @returns {MarkerAction | null}
     */
    readMarkerAction(action) {
        if (action == null) {
            return null;
        }
        if (typeof action !== 'object' || Array.isArray(action)
            || !INTERACTION_ACTIONS.has(action.type)
            || typeof action.target !== 'string'
            || (action.label !== undefined && typeof action.label !== 'string')) {
            throw new Error('Die Datei enthält eine ungültige Wegmarken-Interaktion.');
        }
        const target = action.type === 'section' ? action.target.trim().replace(/^#/, '') : action.target.trim();
        if (!target || (action.type === 'section' && /\s|#/.test(target))) {
            throw new Error('Die Datei enthält eine ungültige Wegmarken-Interaktion.');
        }
        return {
            type: action.type,
            target,
            label: typeof action.label === 'string' ? action.label.trim() : ''
        };
    }

    /**
     * Restores the appearance of a marker and supplies defaults for older files.
     */
    readMarkerStyle(style) {
        if (style !== undefined && (!style || typeof style !== 'object' || Array.isArray(style))) {
            throw new Error('Die Datei enthält ungültige Wegmarken-Stile.');
        }
        const appearance = Object.fromEntries(Object.entries(MARKER_STYLE).map(([key, value]) => (
            [key, style && Object.hasOwn(style, key) ? style[key] : value]
        )));
        const isColor = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
        if (!isColor(appearance.color) || !isColor(appearance.emissive) || !MARKER_TEXTURES.has(appearance.texture)
            || typeof appearance.castShadow !== 'boolean' || typeof appearance.receiveShadow !== 'boolean'
            || !Object.entries(MARKER_STYLE_LIMITS).every(([key, [min, max]]) => (
                Number.isFinite(appearance[key]) && appearance[key] >= min && appearance[key] <= max
            ))) {
            throw new Error('Die Datei enthält ungültige Wegmarken-Stile.');
        }
        return appearance;
    }

}
