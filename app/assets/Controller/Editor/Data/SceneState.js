import {Resources} from '../Assets/Resources.js';
import {
    LIGHT_FIELDS,
    OBJECT_FIELDS,
    SCENE_MATERIAL_FIELDS,
    SHADOW_FIELDS,
    UV_FIELDS
} from './Constants.js';

export class SceneState {

    constructor() {
        this.resources = new Resources();
    }

    /**
     * Captures the editable environment, terrain, lights, and model nodes.
     */
    snapshotScene(scene, objects = this.sceneObjects(scene)) {
        return {
            environment: this.snapshotEnvironment(scene),
            terrain: {...scene.terrain.geometry.parameters},
            objects: Object.fromEntries([...objects].map(([key, object]) => [key, this.snapshotObject(object)]))
        };
    }

    /**
     * Validates scene data against the loaded asset structure and prepares its application.
     */
    prepareSceneState(scene, state, props, resizeTerrain) {
        const hasObjects = state?.objects !== null && state?.objects !== undefined;
        const objects = this.sceneObjects(scene, hasObjects ? props : scene.props);
        const expected = this.snapshotScene(scene, objects);

        const hasEnvironment = state?.environment !== null && state?.environment !== undefined;
        const hasTerrain = Boolean(resizeTerrain) && state?.terrain !== null && state?.terrain !== undefined;

        if (hasEnvironment) {
            if (!this.matchesShape(state.environment, expected.environment)) {
                throw new Error('Die gespeicherten Szeneneinstellungen passen nicht zum Aufbau der Szene.');
            }
            if (state.environment.fog.density < 0 || state.environment.exposure < 0) {
                throw new Error('Die Datei enthält ungültige Darstellungswerte.');
            }
        } else if (!resizeTerrain) {
            throw new Error('Die gespeicherten Szeneneinstellungen passen nicht zum Aufbau der Szene.');
        }

        if (hasTerrain && !this.matchesShape(state.terrain, expected.terrain)) {
            throw new Error('Die gespeicherten Szeneneinstellungen passen nicht zum Aufbau der Szene.');
        }

        let objectEntries = [];
        if (hasObjects) {
            if (typeof state.objects !== 'object' || Array.isArray(state.objects)) {
                throw new Error('Die gespeicherten Szeneneinstellungen passen nicht zum Aufbau der Szene.');
            }
            objectEntries = Object.entries(state.objects).filter(([key]) => resizeTerrain || key !== 'terrain');
            if (!resizeTerrain) {
                const expectedKeys = Object.keys(expected.objects).filter((key) => key !== 'terrain');
                if (objectEntries.length !== expectedKeys.length) {
                    throw new Error('Die gespeicherten Szeneneinstellungen passen nicht zum Aufbau der Szene.');
                }
            }
            for (const [key, object] of objectEntries) {
                const target = expected.objects[key];
                if (!target || !this.matchesShape(object, target)) {
                    throw new Error('Die gespeicherten Szeneneinstellungen passen nicht zum Aufbau der Szene.');
                }
                if (object.type !== target.type || object.asset !== target.asset) {
                    throw new Error('Die Datei enthält ein Objekt mit einem unbekannten Asset oder Typ.');
                }
            }
        } else if (!resizeTerrain) {
            throw new Error('Die gespeicherten Szeneneinstellungen passen nicht zum Aufbau der Szene.');
        }

        return () => {
            if (hasTerrain) {
                resizeTerrain(scene.terrain, state.terrain);
            }
            if (hasEnvironment) {
                this.restoreEnvironment(scene, state.environment);
            }
            for (const [key, objectState] of objectEntries) {
                this.restoreObject(objects.get(key), objectState, scene.shared);
            }
        };
    }

    /**
     * Looks up scene nodes by semantic root and prefab IDs, then by child path within each GLB.
     */
    sceneObjects(scene, props = scene.props) {
        const objects = new Map([
            ['landscape', scene.terrain.parent],
            ['terrain', scene.terrain]
        ]);
        const collect = (object, key) => {
            objects.set(key, object);
            object.children.forEach((child, index) => collect(child, `${key}/${child.userData.projectKey ?? index}`));
        };
        if (props) {
            collect(props, 'models');
        }
        if (scene.lights) {
            collect(scene.lights, 'lights');
        }
        return objects;
    }

    /**
     * Captures both active and inactive environment controls.
     */
    snapshotEnvironment({scene, fog, background, renderer}) {
        return {
            fog: {active: scene.fog !== null, color: fog.color.toArray(), density: fog.density},
            background: {active: scene.background !== null, color: background.color.toArray()},
            exposure: renderer.toneMappingExposure,
            shadows: renderer.shadowMap.enabled
        };
    }

    /**
     * Applies environment settings to the active scene objects.
     */
    restoreEnvironment({scene, fog, background, renderer}, state) {
        fog.color.fromArray(state.fog.color);
        fog.density = state.fog.density;
        scene.fog = state.fog.active ? fog : null;
        background.color.fromArray(state.background.color);
        scene.background = state.background.active ? background.color : null;
        renderer.toneMappingExposure = state.exposure;
        renderer.shadowMap.enabled = state.shadows;
    }

    /**
     * Captures transform, visibility, and supported light or mesh properties of one node.
     */
    snapshotObject(object) {
        return {
            type: object.type,
            asset: object.userData.projectAsset ?? null,
            values: this.snapshotFields(object, OBJECT_FIELDS),
            position: object.position.toArray(),
            rotation: object.rotation.toArray().slice(0, 3),
            scale: object.scale.toArray(),
            light: object.isLight ? this.snapshotFields(object, LIGHT_FIELDS) : null,
            shadow: object.shadow ? this.snapshotFields(object.shadow, SHADOW_FIELDS) : null,
            materials: object.isMesh ? [object.material].flat().map((material) => this.snapshotMaterial(material)) : []
        };
    }

    /**
     * Applies a validated node state and preserves sharing on unchanged material slots.
     */
    restoreObject(object, state, shared) {
        this.restoreFields(object, state.values);
        object.position.fromArray(state.position);
        object.rotation.fromArray(state.rotation);
        object.scale.fromArray(state.scale);
        if (state.light) {
            this.restoreFields(object, state.light);
        }
        if (state.shadow) {
            this.restoreFields(object.shadow, state.shadow);
        }
        state.materials.forEach((material, index) => this.restoreMaterial(object, index, material, shared));
    }

    /**
     * Captures material values and UV transforms.
     */
    snapshotMaterial(material) {
        const textures = Object.fromEntries(Object.entries(material)
            .filter(([, value]) => value?.isTexture)
            .map(([key, texture]) => [key, this.snapshotFields(texture, UV_FIELDS)]));
        return {values: this.snapshotFields(material, SCENE_MATERIAL_FIELDS), textures};
    }

    /**
     * Applies material edits to a local copy only where a slot differs from the saved state.
     */
    restoreMaterial(mesh, index, state, shared) {
        const current = this.snapshotMaterial([mesh.material].flat()[index]);
        if (JSON.stringify(current) === JSON.stringify(state)) {
            return;
        }
        const material = this.resources.writableMaterial(mesh, index, shared);
        this.restoreFields(material, state.values);
        for (const [key, settings] of Object.entries(state.textures)) {
            if (JSON.stringify(settings) !== JSON.stringify(current.textures[key])) {
                this.restoreFields(this.resources.writableTexture(material, key, shared), settings);
            }
        }
        material.needsUpdate = true;
    }

    /**
     * Reads allowlisted properties as JSON primitives or component arrays.
     */
    snapshotFields(owner, keys) {
        return Object.fromEntries(keys.filter((key) => key in owner).map((key) => {
            const value = owner[key];
            return [key, value?.toArray ? value.toArray() : value];
        }));
    }

    /**
     * Restores validated allowlisted properties while keeping references used by UI bindings.
     */
    restoreFields(owner, fields) {
        for (const [key, value] of Object.entries(fields)) {
            if (Array.isArray(value)) {
                owner[key].fromArray(value);
            } else {
                owner[key] = value;
            }
        }
    }

    /**
     * Checks the keys, vector lengths, and primitive types expected by the loaded scene.
     */
    matchesShape(value, expected) {
        if (expected === null) {
            return value === null;
        }
        if (Array.isArray(expected)) {
            return Array.isArray(value) && value.length === expected.length
                && expected.every((item, index) => this.matchesShape(value[index], item));
        }
        if (typeof expected === 'object') {
            return value !== null && typeof value === 'object' && !Array.isArray(value)
                && Object.keys(value).length === Object.keys(expected).length
                && Object.entries(expected).every(([key, item]) => (
                    Object.hasOwn(value, key) && this.matchesShape(value[key], item)
                ));
        }
        return typeof value === typeof expected && (typeof value !== 'number' || Number.isFinite(value));
    }

}
