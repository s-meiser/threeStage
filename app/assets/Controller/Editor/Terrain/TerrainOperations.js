import {MathUtils} from 'three';
import {DOCUMENT_VERSION, TERRAIN_FIELD_LIMITS, TERRAIN_GENERATORS} from '../Data/Constants.js';

export class TerrainOperations {

    constructor() {
        /** @type {Map<string, GaussianHillOperation>} */
        this.records = new Map();
    }

    /**
     * Appends a new operation initialized with its generator defaults, optional XZ coordinates, and field overrides.
     * @param {string} [templateId='gaussianHill'] Generator template identifier.
     * @param {{x?: number, z?: number} | null} [position=null] Optional terrain-local XZ coordinates.
     * @param {{radius?: number, strength?: number} | null} [overrides=null] Optional generator parameter overrides.
     * @returns {string}
     */
    add(templateId = 'gaussianHill', position = null, overrides = null) {
        const generator = TERRAIN_GENERATORS.get(templateId);
        if (!generator) {
            throw new Error('Unbekannte Gelände-Vorlage.');
        }
        const clampField = (key, value) => {
            const [min, max] = TERRAIN_FIELD_LIMITS[key];
            const rounded = Math.round(MathUtils.clamp(value, min, max) * 100) / 100;
            return rounded === 0 ? 0 : rounded;
        };
        const coords = position && Number.isFinite(position.x) && Number.isFinite(position.z)
            ? {x: clampField('x', position.x), z: clampField('z', position.z)}
            : {};
        const params = {};
        if (overrides && Number.isFinite(overrides.radius)) {
            params.radius = clampField('radius', overrides.radius);
        }
        if (overrides && Number.isFinite(overrides.strength)) {
            params.strength = clampField('strength', overrides.strength);
        }
        const id = MathUtils.generateUUID();
        this.records.set(id, {id, type: generator.type, ...generator.defaults, ...params, ...coords});
        return id;
    }

    /**
     * Replaces active operations with the validated operations of an opened project.
     */
    replace(operations) {
        this.records = new Map(operations.map((operation) => [operation.id, {...operation}]));
    }

    /**
     * Returns serializable terrain operations.
     */
    toDocument() {
        return [...this.records.values()].map(({id, type, x, z, radius, strength}) => ({
            id, type, x, z, radius, strength
        }));
    }

    /**
     * Validates terrain operations from an imported project before mutating live state.
     */
    readTerrainOperations(document) {
        if (document === undefined) {
            return [];
        }
        if (!document || typeof document !== 'object' || Array.isArray(document) || document.version !== DOCUMENT_VERSION) {
            throw new Error('Die Datei enthält keine unterstützten Editorobjekte.');
        }
        if (document.terrain === undefined) {
            return [];
        }
        if (!Array.isArray(document.terrain)) {
            throw new Error('Die Datei enthält ungültige Geländedaten.');
        }
        const ids = new Set();
        return document.terrain.map((entry) => {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)
                || typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id)
                || !TERRAIN_GENERATORS.has(entry.type)
                || !Object.keys(entry).every((key) => key === 'id' || key === 'type' || Object.hasOwn(TERRAIN_FIELD_LIMITS, key))
                || !Object.entries(TERRAIN_FIELD_LIMITS).every(([key, [min, max]]) => (
                    Number.isFinite(entry[key]) && entry[key] >= min && entry[key] <= max
                ))) {
                throw new Error('Die Datei enthält ungültige oder doppelte Gelände-Einträge.');
            }
            ids.add(entry.id);
            const normalize = (value) => value === 0 ? 0 : value;
            return {
                id: entry.id,
                type: entry.type,
                x: normalize(entry.x),
                z: normalize(entry.z),
                radius: normalize(entry.radius),
                strength: normalize(entry.strength)
            };
        });
    }

}
