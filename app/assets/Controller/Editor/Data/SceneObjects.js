import {MathUtils} from 'three';
import {
    DOCUMENT_VERSION,
    MARKER_BADGE_MAX_LENGTH,
    MARKER_STYLE,
    MARKER_STYLE_LIMITS,
    MARKER_TEXTURES,
    OBJECT_TEMPLATES,
    POSITION_LIMIT
} from './Constants.js';

/**
 * @typedef {object} Marker
 * @property {string} id Stable object ID.
 * @property {'marker'} type Editor object type.
 * @property {string} name Display name.
 * @property {string} badge Optional short label displayed on the 3D pin (empty hides text).
 * @property {string | null} groupId Assigned custom group ID, or null for root level.
 * @property {number[]} position Local/world coordinates in XYZ order.
 * @property {{type: 'section', target: string} | null} action Optional section link.
 * @property {typeof MARKER_STYLE} style Size and appearance of the 3D marker.
 */

export class SceneObjects {

    constructor() {
        /** @type {Map<string, Marker>} */
        this.records = new Map();
        this.counter = 0;
    }

    /**
     * Adds a new object with the defaults of the selected template.
     */
    add(templateId, point, groupId = null) {
        const {type, name, style} = OBJECT_TEMPLATES.get(templateId);
        const id = MathUtils.generateUUID();
        const count = ++this.counter;
        const label = `${name} ${count}`;
        this.records.set(id, {
            id,
            type,
            name: label,
            badge: String(count).padStart(2, '0'),
            groupId,
            position: point.toArray(),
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
     * Returns serializable editor object data.
     */
    toDocument() {
        return {version: DOCUMENT_VERSION, objects: [...this.records.values()]};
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
                || !Array.isArray(object.position) || object.position.length !== 3
                || !object.position.every((value) => Number.isFinite(value) && Math.abs(value) <= POSITION_LIMIT)
                || (object.action != null && (object.action.type !== 'section'
                    || typeof object.action.target !== 'string' || !/^[^\s#]+$/.test(object.action.target)))) {
                throw new Error('Die Datei enthält ungültige oder doppelte Wegmarken.');
            }
            ids.add(object.id);
            const {id, type, name, badge, groupId, position, action} = object;
            return {
                id,
                type,
                name,
                badge: typeof badge === 'string' ? badge.trim() : '',
                groupId: groupId ?? null,
                position,
                action: action ?? null,
                style: this.readMarkerStyle(object.style)
            };
        });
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
