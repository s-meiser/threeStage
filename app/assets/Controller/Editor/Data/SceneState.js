import {Resources} from '../Assets/Resources.js';
import {NebulaCloud} from '../Procedural/SpaceCloud/NebulaCloud.js';
import {WindSystem} from '../World/WindSystem.js';
import {
    INTERACTION_ACTIONS,
    LIGHT_FIELDS,
    OBJECT_FIELDS,
    SCENE_MATERIAL_FIELDS,
    SHADOW_FIELDS,
    UV_FIELDS
} from './Constants.js';

export class SceneState {

    constructor() {
        this.resources = new Resources();
        this.windSystem = new WindSystem();
    }

    /**
     * Captures the editable environment, terrain, lights, and model nodes.
     */
    snapshotScene(scene, objects = this.sceneObjects(scene)) {
        return {
            environment: this.snapshotEnvironment(scene),
            terrain: scene.terrain ? {...scene.terrain.geometry.parameters} : null,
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
        const hasTerrain = Boolean(resizeTerrain && scene.terrain) && state?.terrain !== null && state?.terrain !== undefined;

        if (hasEnvironment) {
            const {wind, spaceBackdrop, ...baseEnvironment} = state.environment ?? {};
            const {wind: _expectedWind, spaceBackdrop: _expectedBackdrop, ...baseExpectedEnvironment} = expected.environment;
            const validBackdrop = scene.spaceBackdrop ? scene.spaceBackdrop.isValidState(spaceBackdrop) : true;
            if (!this.matchesShape(baseEnvironment, baseExpectedEnvironment)
                || !this.windSystem.isValidState(wind)
                || !validBackdrop) {
                throw new Error('Die gespeicherten Szeneneinstellungen passen nicht zum Aufbau der Szene.');
            }
            if (baseEnvironment.fog.density < 0 || baseEnvironment.exposure < 0) {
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
                if (!target) {
                    throw new Error('Die gespeicherten Szeneneinstellungen passen nicht zum Aufbau der Szene.');
                }
                const {interaction, locked, wind, nebulaCloud, ...baseObject} = object ?? {};
                const {
                    interaction: _expectedInteraction,
                    locked: _expectedLocked,
                    wind: _expectedWind,
                    nebulaCloud: _expectedCloud,
                    ...baseTarget
                } = target;
                if (!this.matchesShape(baseObject, baseTarget)
                    || !this.isValidInteraction(interaction)
                    || !this.windSystem.isValidObjectWind(wind)
                    || !NebulaCloud.isValidConfig(nebulaCloud)
                    || (locked !== undefined && typeof locked !== 'boolean')) {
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
        const objects = new Map();
        if (scene.terrain) {
            if (scene.terrain.parent) {
                objects.set('landscape', scene.terrain.parent);
            }
            objects.set('terrain', scene.terrain);
        }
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
    snapshotEnvironment({scene, fog, background, renderer, wind, spaceBackdrop}) {
        return {
            fog: {active: scene.fog !== null, color: fog.color.toArray(), density: fog.density},
            background: {active: scene.background !== null, color: background.color.toArray()},
            exposure: renderer.toneMappingExposure,
            shadows: renderer.shadowMap.enabled,
            ...(wind ? {wind: wind.snapshotState()} : {}),
            ...(spaceBackdrop ? {spaceBackdrop: spaceBackdrop.snapshotState()} : {})
        };
    }

    /**
     * Applies environment settings to the active scene objects.
     */
    restoreEnvironment({scene, fog, background, renderer, wind, spaceBackdrop}, state) {
        fog.color.fromArray(state.fog.color);
        fog.density = state.fog.density;
        scene.fog = state.fog.active ? fog : null;
        background.color.fromArray(state.background.color);
        scene.background = state.background.active ? background.color : null;
        renderer.toneMappingExposure = state.exposure;
        renderer.shadowMap.enabled = state.shadows;
        if (wind) {
            wind.restoreState(state.wind);
        }
        if (spaceBackdrop) {
            spaceBackdrop.restoreState(state.spaceBackdrop);
        }
    }

    /**
     * Captures transform, visibility, interaction metadata, and supported light or mesh properties of one node.
     */
    snapshotObject(object) {
        const snapshot = {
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
        const interaction = this.snapshotInteraction(object);
        if (interaction) {
            snapshot.interaction = interaction;
        }
        if (object.userData?.locked) {
            snapshot.locked = true;
        }
        const wind = object.userData?.wind;
        if (wind && typeof wind.receive === 'boolean' && (wind.receive || (Number.isFinite(wind.strength) && wind.strength !== 1))) {
            snapshot.wind = {
                receive: wind.receive,
                strength: Number.isFinite(wind.strength) ? wind.strength : 1
            };
        }
        if (object.userData?.nebulaCloud) {
            snapshot.nebulaCloud = NebulaCloud.normalizeConfig(object.userData.nebulaCloud);
        }
        return snapshot;
    }

    /**
     * Extracts normalized declarative click-interaction metadata when enabled on an object.
     * @param {import('three').Object3D} object Scene node to inspect.
     * @returns {{enabled: true, action: string, target: string, label: string} | null}
     */
    snapshotInteraction(object) {
        const interaction = object.userData?.interaction;
        if (!interaction?.enabled || !INTERACTION_ACTIONS.has(interaction.action)) {
            return null;
        }
        const target = interaction.action === 'section'
            ? String(interaction.target ?? '').trim().replace(/^#/, '')
            : String(interaction.target ?? '').trim();
        return {
            enabled: true,
            action: interaction.action,
            target,
            label: String(interaction.label ?? '').trim()
        };
    }

    /**
     * Validates an optional object interaction entry from saved JSON.
     * @param {unknown} interaction Candidate interaction payload.
     * @returns {boolean}
     */
    isValidInteraction(interaction) {
        if (interaction === undefined || interaction === null) {
            return true;
        }
        if (typeof interaction !== 'object' || Array.isArray(interaction)) {
            return false;
        }
        return typeof interaction.enabled === 'boolean'
            && INTERACTION_ACTIONS.has(interaction.action)
            && typeof interaction.target === 'string'
            && (interaction.label === undefined || typeof interaction.label === 'string');
    }

    /**
     * Applies a validated node state and preserves sharing on unchanged material slots.
     */
    restoreObject(object, state, shared) {
        this.restoreFields(object, state.values);
        object.position.fromArray(state.position);
        object.rotation.fromArray(state.rotation);
        object.scale.fromArray(state.scale);
        if (state.interaction?.enabled) {
            object.userData.interaction = {
                enabled: true,
                action: state.interaction.action,
                target: state.interaction.target,
                label: state.interaction.label ?? ''
            };
        } else {
            delete object.userData.interaction;
        }
        if (state.locked) {
            object.userData.locked = true;
        } else {
            delete object.userData.locked;
        }
        if (state.wind && typeof state.wind.receive === 'boolean') {
            object.userData.wind = {
                receive: state.wind.receive,
                strength: Number.isFinite(state.wind.strength) ? state.wind.strength : 1
            };
        } else {
            delete object.userData.wind;
        }
        if (state.nebulaCloud && typeof state.nebulaCloud === 'object') {
            object.userData.nebulaCloud = NebulaCloud.normalizeConfig(state.nebulaCloud);
        } else if (object.userData?.projectAsset !== 'nebula-cloud') {
            delete object.userData.nebulaCloud;
        }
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
