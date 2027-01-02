import {MathUtils} from 'three';
import {Resources} from '../Assets/Resources.js';
import {
    AXES_LOWER,
    INSPECTOR_MATERIAL_FIELDS,
    INTERACTION_ACTIONS,
    TERRAIN_LIMITS,
    TEXTURE_LABELS
} from '../Data/Constants.js';
import {NebulaCloud} from '../Procedural/SpaceCloud/NebulaCloud.js';
import {Terrain} from '../Terrain/Terrain.js';
import {TerrainMaterialCatalog} from '../Terrain/TerrainMaterialCatalog.js';

export class ObjectProperties {

    constructor() {
        this.resources = new Resources();
        this.terrainManager = new Terrain();
        /** @type {WeakMap<import('three').Object3D, boolean>} */
        this.uniformScale = new WeakMap();
    }

    /**
     * Creates a field for a scalar or color on a live object.
     */
    property(object, key, label, type = 'number', limits) {
        return {
            label, type, ...limits,
            read: () => type === 'color' ? `#${object[key].getHexString()}` : object[key],
            write: (value) => {
                if (type === 'color') {
                    object[key].set(value);
                } else {
                    object[key] = value;
                }
            }
        };
    }

    /**
     * Shows position, rotation in degrees, and scale in the parent's coordinate system.
     */
    transforms(object) {
        return [
            ...AXES_LOWER.map((axis) => this.property(object.position, axis, `Position ${axis.toUpperCase()}`)),
            ...AXES_LOWER.map((axis) => ({
                label: `Drehung ${axis.toUpperCase()} (°)`,
                type: 'number',
                read: () => MathUtils.radToDeg(object.rotation[axis]),
                write: (value) => { object.rotation[axis] = MathUtils.degToRad(value); }
            })),
            {
                label: 'Gemeinsam skalieren', type: 'checkbox', contextOnly: true,
                read: () => this.uniformScale.get(object) ?? true,
                write: (value) => { this.uniformScale.set(object, Boolean(value)); }
            },
            ...AXES_LOWER.map((axis) => ({
                label: `Skalierung ${axis.toUpperCase()}`,
                type: 'number',
                refresh: true,
                read: () => object.scale[axis],
                write: (value) => {
                    const uniform = this.uniformScale.get(object) ?? true;
                    if (uniform) {
                        const previous = object.scale[axis];
                        if (previous !== 0) {
                            const factor = value / previous;
                            object.scale.multiplyScalar(factor);
                            object.scale[axis] = value;
                        } else {
                            object.scale.set(value, value, value);
                        }
                    } else {
                        object.scale[axis] = value;
                    }
                }
            }))
        ];
    }

    /**
     * Exposes terrain dimensions through the terrain manager.
     */
    terrainGeometry(terrain) {
        return {
            label: 'Geländegeometrie',
            open: true,
            fields: [
                ['width', 'Breite (X)'], ['height', 'Tiefe (Z)'],
                ['widthSegments', 'Segmente X'], ['heightSegments', 'Segmente Z']
            ].map(([key, label]) => {
                const [min, max, step] = TERRAIN_LIMITS[key];
                return {
                    label, type: 'number', min, max, step,
                    read: () => terrain.geometry.parameters[key],
                    write: (value) => this.terrainManager.resizeTerrain(terrain, {
                        ...terrain.geometry.parameters,
                        [key]: value
                    })
                };
            })
        };
    }

    /**
     * Creates a field that resolves its owner again after a shared resource is cloned.
     */
    resourceProperty(resolve, key, label, type, limits) {
        const options = [key, label, type, limits];
        return {
            ...this.property(resolve(), ...options),
            read: () => this.property(resolve(), ...options).read(),
            write: (value) => this.property(resolve(true), ...options).write(value)
        };
    }

    /**
     * Exposes material slots and their UV controls. Loaded GLB resources are cloned on first edit.
     */
    materials(mesh, shared) {
        const slots = [mesh.material].flat();
        return slots.flatMap((initial, index) => {
            const material = (writable) => (
                writable ? this.resources.writableMaterial(mesh, index, shared) : [mesh.material].flat()[index]
            );
            const fields = INSPECTOR_MATERIAL_FIELDS.filter(([key]) => (
                key === 'bumpScale' ? Boolean(initial.bumpMap) : key in initial
            )).map((options) => {
                const field = this.resourceProperty(material, ...options);
                return {
                    ...field,
                    write: (value) => {
                        field.write(value);
                        material().needsUpdate = true;
                    }
                };
            });
            if (initial.aoMap) {
                fields.push(this.resourceProperty(material, 'aoMapIntensity', 'Umgebungsschatten', 'number', {min: 0}));
            }
            if (initial.normalMap) {
                for (const axis of ['x', 'y']) {
                    fields.push(this.resourceProperty(
                        (writable) => material(writable).normalScale, axis, `Normalenstärke ${axis.toUpperCase()}`
                    ));
                }
            }
            const textures = Object.entries(initial).filter(([, texture]) => texture?.isTexture).map(([key]) => {
                const texture = (writable) => {
                    const owner = material(writable);
                    return writable ? this.resources.writableTexture(owner, key, shared) : owner[key];
                };
                return {
                    label: (TEXTURE_LABELS[key] ?? key) + (slots.length > 1 ? ` (${index + 1})` : ''),
                    fields: [
                        ...['x', 'y'].map((axis) => this.resourceProperty(
                            (writable) => texture(writable).repeat, axis, `Wiederholung ${axis.toUpperCase()}`
                        )),
                        ...['x', 'y'].map((axis) => this.resourceProperty(
                            (writable) => texture(writable).offset, axis, `Versatz ${axis.toUpperCase()}`
                        )),
                        ...['x', 'y'].map((axis) => this.resourceProperty(
                            (writable) => texture(writable).center, axis, `Drehzentrum ${axis.toUpperCase()}`
                        )),
                        {
                            label: 'Drehung (°)', type: 'number',
                            read: () => MathUtils.radToDeg(texture().rotation),
                            write: (value) => { texture(true).rotation = MathUtils.degToRad(value); }
                        }
                    ]
                };
            });
            return [{label: slots.length === 1 ? 'Material' : `Material ${index + 1}`, fields}, ...textures];
        });
    }

    /**
     * Exposes global PBR terrain texture template selection and live shader/splat tuning controls.
     * @param {import('three').Mesh} terrain Active terrain mesh.
     * @param {{onSelectPreset?: (presetId: string) => void, onReset?: () => void} | null} [callbacks=null] Optional hooks.
     * @returns {{label: string, open: boolean, fields: Array<object>, actions?: HTMLElement}}
     */
    terrainMaterialPreset(terrain, callbacks = null) {
        const controller = TerrainMaterialCatalog.getController(terrain);
        const fields = [
            {
                label: 'Vorlage',
                type: 'select',
                contextOnly: true,
                options: () => [
                    {value: 'default', label: 'Standard (Drahtgitter / Einfach)'},
                    ...TerrainMaterialCatalog.listTemplates().map(({id, label}) => ({value: id, label}))
                ],
                read: () => TerrainMaterialCatalog.getController(terrain)?.presetId ?? 'default',
                write: (presetId) => {
                    callbacks?.onSelectPreset?.(presetId);
                }
            }
        ];

        let actions;
        if (controller) {
            const {config, layerLabels} = controller;
            const tileField = (key, label) => ({
                label,
                type: 'number',
                min: 0.2,
                max: 6,
                step: 0.05,
                read: () => config.tileScales[key],
                write: (value) => {
                    config.tileScales[key] = value;
                    controller.syncShaderUniforms();
                }
            });
            const shaderField = (key, label, min, max, step = 0.05) => ({
                label,
                type: 'number',
                min,
                max,
                step,
                read: () => config.shader[key],
                write: (value) => {
                    config.shader[key] = value;
                    controller.syncShaderUniforms();
                }
            });
            const splatField = (key, label, min, max, step = 0.05) => ({
                label,
                type: 'number',
                min,
                max,
                step,
                read: () => config.splat[key],
                write: (value) => {
                    config.splat[key] = value;
                    controller.rebuildSplat();
                }
            });

            fields.push(
                tileField('ground', `Kachelgröße ${layerLabels.ground}`),
                tileField('trail', `Kachelgröße ${layerLabels.trail}`),
                tileField('leaves', `Kachelgröße ${layerLabels.leaves}`),
                shaderField('normalStrength', 'Normalenstärke (Relief)', 0, 3, 0.05),
                shaderField('heightInfluence', 'Height-Blend-Stärke', 0, 1.2, 0.05),
                shaderField('blendContrast', 'Übergangs-Weichheit', 0.05, 0.8, 0.02),
                shaderField('antiTilingScale', 'Anti-Tiling-Skala', 0.05, 2, 0.05),
                shaderField('macroStrength', 'Makro-Farbvariation', 0, 1.5, 0.05),
                {
                    label: 'Drahtgitter-Hilfsraster',
                    type: 'checkbox',
                    read: () => Boolean(config.wireframeUnderlay),
                    write: (value) => {
                        controller.setWireframeUnderlay?.(Boolean(value));
                    }
                }
            );
            if (controller.splatMode === 'procedural') {
                fields.push(
                    splatField('trailWidth', 'Wegbreite (m)', 0, 6, 0.05),
                    splatField('trailSoftness', 'Weg-Weichheit', 0.05, 3, 0.05),
                    splatField('trailEdgeNoise', 'Weg-Ausfransung', 0, 2.5, 0.05),
                    splatField('leavesTreeRadius', 'Laub-Radius Baum (m)', 0, 30, 0.5),
                    splatField('leavesTreeStrength', 'Laubanteil Baum', 0, 1, 0.05),
                    splatField('leavesShoulderStrength', 'Laubanteil Wegrand', 0, 1, 0.05),
                    splatField('leavesForestStrength', 'Laubanteil Waldfläche', 0, 1, 0.05)
                );
            }

            actions = document.createElement('div');
            actions.className = 'editor-placement__controls';
            const resetButton = document.createElement('button');
            resetButton.type = 'button';
            resetButton.textContent = controller.splatMode === 'blank'
                ? 'Leinwand leeren'
                : (controller.splatMode === 'ground' ? 'Auf Waldboden zurücksetzen' : 'Standardwerte zurücksetzen');
            resetButton.addEventListener('click', () => {
                controller.resetDefaults();
                callbacks?.onReset?.();
            });
            actions.append(resetButton);
        }

        return {
            id: 'terrain-material-preset',
            label: 'Textur-Template (PBR)',
            open: Boolean(controller),
            fields,
            ...(actions ? {actions} : {})
        };
    }

    /**
     * Builds sections that match the selected object's capabilities.
     * @param {import('three').Object3D} object Selected scene node.
     * @param {import('three').Mesh | null} terrain Active terrain mesh.
     * @param {WeakSet<object>} shared Shared resources registry.
     * @param {boolean} [groupTransform=false] Whether transform section represents a group.
     * @param {import('../World/WindSystem.js').WindSystem | null} [windSystem=null] Active scene wind system.
     * @param {{onSelectPreset?: (presetId: string) => void, onReset?: () => void} | null} [terrainPresetCallbacks=null]
     * Callbacks for switching or resetting global PBR terrain texture templates.
     */
    objectProperties(object, terrain, shared, groupTransform = false, windSystem = null, terrainPresetCallbacks = null) {
        const general = [
            this.property(object, 'name', 'Name', 'text'),
            this.property(object, 'visible', 'Sichtbar', 'checkbox'),
            this.property(object, 'renderOrder', 'Zeichenreihenfolge')
        ];
        if (object.isMesh || object.userData.placementAsset) {
            general.push(this.property(object, 'receiveShadow', 'Schatten empfangen', 'checkbox'));
        }
        if (object.isMesh || object.shadow || object.userData.placementAsset) {
            general.push(this.property(object, 'castShadow', 'Schatten werfen', 'checkbox'));
        }
        const sections = [
            {label: 'Objekt', open: true, fields: general},
            {
                label: groupTransform ? 'Gruppentransformation' : 'Transformation',
                open: !groupTransform,
                fields: this.transforms(object)
            }
        ];
        if (object === terrain) {
            sections.push(
                this.terrainGeometry(terrain),
                this.terrainMaterialPreset(terrain, terrainPresetCallbacks)
            );
        }
        if (this.supportsNebulaCloud(object)) {
            sections.push(this.nebulaCloud(object, shared));
        }
        if (this.supportsInteraction(object, terrain)) {
            sections.push(this.interaction(object));
        }
        if (this.supportsWind(object, terrain)) {
            sections.push(this.wind(object, shared, windSystem));
        }
        if (object.isMesh) {
            sections.push(...this.materials(object, shared));
        }
        if (object.isLight) {
            const lights = [
                ['color', 'Lichtfarbe', 'color'],
                ['groundColor', 'Bodenfarbe', 'color'],
                ['intensity', 'Intensität', 'number', {min: 0}],
                ['distance', 'Reichweite', 'number', {min: 0}],
                ['decay', 'Abfall', 'number', {min: 0}]
            ];
            sections.push({
                label: 'Licht', open: true,
                fields: lights.filter(([key]) => key in object).map((options) => this.property(object, ...options))
            });
        }
        if (object.shadow) {
            sections.push({
                label: 'Schatten',
                fields: [
                    this.property(object.shadow, 'intensity', 'Intensität', 'number', {min: 0, max: 1}),
                    this.property(object.shadow, 'bias', 'Bias'),
                    this.property(object.shadow, 'normalBias', 'Normal Bias'),
                    this.property(object.shadow, 'radius', 'Radius', 'number', {min: 0})
                ]
            });
        }
        return sections;
    }

    /**
     * Checks whether a scene node is a modular procedural 3D NebulaCloud prop.
     * @param {import('three').Object3D} object Inspected scene object.
     * @returns {boolean}
     */
    supportsNebulaCloud(object) {
        return Boolean(
            object
            && (object.userData?.projectAsset === 'nebula-cloud'
                || object.userData?.nebulaCloud
                || NebulaCloud.findCloudMesh(object))
        );
    }

    /**
     * Exposes real-time 3D NebulaCloud modulation controls (presets, colors, stacked layers,
     * spread, thickness, tilt, turbulence, coverage, softness, blending mode, and seed).
     * @param {import('three').Object3D} object Placed NebulaCloud root node.
     * @param {WeakSet<object>} shared Shared resources registry.
     * @returns {{label: string, open: boolean, fields: Array<object>}}
     */
    nebulaCloud(object, shared) {
        const getConfig = () => NebulaCloud.getOrInitConfig(object);
        const apply = (rebuildGeometry = false) => {
            NebulaCloud.applyConfigToObject(object, shared, {rebuildGeometry});
        };
        const numField = (key, label, {min, max, step = 0.05, rebuild = false}) => ({
            label,
            type: 'number',
            min,
            max,
            step,
            read: () => getConfig()[key],
            write: (value) => {
                const current = getConfig();
                current[key] = value;
                Object.assign(current, NebulaCloud.normalizeConfig(current));
                apply(rebuild);
            }
        });
        const colorField = (key, label) => ({
            label,
            type: 'color',
            read: () => getConfig()[key],
            write: (value) => {
                const current = getConfig();
                current[key] = value;
                Object.assign(current, NebulaCloud.normalizeConfig(current));
                apply(false);
            }
        });

        return {
            label: '3D-Nebelwolke',
            open: true,
            fields: [
                {
                    label: 'Stil-Preset',
                    type: 'select',
                    refresh: true,
                    options: () => [
                        {value: '', label: '— Preset anwenden —'},
                        ...[...NebulaCloud.PRESETS].map(([id, preset]) => ({value: id, label: preset.label}))
                    ],
                    read: () => '',
                    write: (presetId) => {
                        const preset = NebulaCloud.PRESETS.get(presetId);
                        if (!preset) {
                            return;
                        }
                        const current = getConfig();
                        const {label: _l, ...values} = preset;
                        Object.assign(current, NebulaCloud.normalizeConfig({...current, ...values}));
                        apply(true);
                    }
                },
                colorField('coreColor', 'Kernfarbe'),
                colorField('edgeColor', 'Randfarbe'),
                {
                    label: 'Mischmodus',
                    type: 'select',
                    options: () => [
                        {value: 'additive', label: 'Additiv (Leucht-Nebel)'},
                        {value: 'normal', label: 'Normal (Dunkler Staub)'}
                    ],
                    read: () => getConfig().blending,
                    write: (value) => {
                        getConfig().blending = value === 'normal' ? 'normal' : 'additive';
                        apply(false);
                    }
                },
                numField('opacity', 'Dichte / Deckkraft', {min: 0.02, max: 2.0, step: 0.01}),
                numField('layers', 'Wolken-Schichten', {min: 3, max: 28, step: 1, rebuild: true}),
                numField('spreadX', 'Ausbreitung X (m)', {min: 2, max: 200, step: 1, rebuild: true}),
                numField('spreadZ', 'Ausbreitung Z (m)', {min: 2, max: 200, step: 1, rebuild: true}),
                numField('thickness', 'Schichthöhe Y (m)', {min: 0.2, max: 40, step: 0.1, rebuild: true}),
                numField('tilt', '3D-Kippung (°)', {min: 0, max: 85, step: 1, rebuild: true}),
                numField('frequency', 'Struktur / Feinheit', {min: 0.8, max: 8.0, step: 0.05}),
                numField('turbulence', 'Turbulenz / Wirbel', {min: 0, max: 2.8, step: 0.05}),
                numField('coverage', 'Wolken-Füllgrad', {min: 0.1, max: 0.95, step: 0.01}),
                numField('softness', 'Rand-Weichheit', {min: 0.15, max: 1.0, step: 0.01}),
                numField('driftSpeed', 'Nebel-Drift', {min: -1.0, max: 1.0, step: 0.01}),
                numField('rotationSpeed', 'Drehung (°/s)', {min: -5.0, max: 5.0, step: 0.05}),
                numField('seed', 'Form-Seed', {min: 1, max: 99999, step: 1, rebuild: true})
            ]
        };
    }

    /**
     * Checks whether a scene node should expose declarative click-interaction metadata.
     * @param {import('three').Object3D} object Inspected scene object.
     * @param {import('three').Mesh | null} terrain Active terrain mesh.
     * @returns {boolean}
     */
    supportsInteraction(object, terrain) {
        if (!object || object === terrain || object.isLight) {
            return false;
        }
        return Boolean(object.userData.projectAsset || object.isMesh);
    }

    /**
     * Checks whether a scene node can opt into scene-wide GPU wind physics.
     * @param {import('three').Object3D} object Inspected scene object.
     * @param {import('three').Mesh | null} terrain Active terrain mesh.
     * @returns {boolean}
     */
    supportsWind(object, terrain) {
        if (!object || object === terrain || object.isLight) {
            return false;
        }
        if (object.userData?.projectAsset || object.userData?.placementAsset || object.isMesh) {
            return true;
        }
        return object.name === 'Gras';
    }

    /**
     * Exposes per-object wind reception controls stored in object.userData.wind.
     * @param {import('three').Object3D} object Target scene node.
     * @param {WeakSet<object>} shared Shared resources registry.
     * @param {import('../World/WindSystem.js').WindSystem | null} windSystem Active scene wind system.
     * @returns {{label: string, open: boolean, fields: Array<object>}}
     */
    wind(object, shared, windSystem) {
        const ensure = () => {
            if (!object.userData.wind) {
                object.userData.wind = {receive: false, strength: 1};
            }
            return object.userData.wind;
        };
        const sync = () => {
            const current = object.userData.wind;
            if (current && !current.receive && (current.strength ?? 1) === 1) {
                delete object.userData.wind;
            }
            windSystem?.syncObjectTree(object, shared);
        };
        const current = object.userData.wind;
        return {
            label: 'Wind / Physik',
            open: Boolean(current?.receive),
            fields: [
                {
                    label: 'Empfängt Wind',
                    type: 'checkbox',
                    refresh: true,
                    read: () => Boolean(object.userData.wind?.receive),
                    write: (value) => {
                        ensure().receive = Boolean(value);
                        sync();
                    }
                },
                {
                    label: 'Wind-Einfluss',
                    type: 'number',
                    min: 0,
                    max: 3,
                    read: () => object.userData.wind?.strength ?? 1,
                    write: (value) => {
                        ensure().strength = Math.max(0, value);
                        sync();
                    }
                }
            ]
        };
    }

    /**
     * Exposes declarative click-interaction fields stored in object.userData.interaction.
     * @param {import('three').Object3D} object Inspected 3D model or mesh.
     * @returns {{label: string, open: boolean, fields: Array<object>}}
     */
    interaction(object) {
        const ensure = () => {
            if (!object.userData.interaction) {
                object.userData.interaction = {enabled: false, action: 'section', target: '', label: ''};
            }
            return object.userData.interaction;
        };
        const current = object.userData.interaction;
        return {
            label: 'Interaktion',
            open: Boolean(current?.enabled),
            fields: [
                {
                    label: 'Anklickbar', type: 'checkbox', refresh: true,
                    read: () => Boolean(object.userData.interaction?.enabled),
                    write: (value) => {
                        const state = ensure();
                        state.enabled = Boolean(value);
                        if (!state.enabled && !state.target && !state.label) {
                            delete object.userData.interaction;
                        }
                    }
                },
                {
                    label: 'Aktion', type: 'select',
                    options: () => [...INTERACTION_ACTIONS].map(([value, label]) => ({value, label})),
                    read: () => object.userData.interaction?.action ?? 'section',
                    write: (value) => {
                        ensure().action = value;
                    }
                },
                {
                    label: 'Ziel', type: 'text', placeholder: 'z. B. projekte, https://… oder Event', refresh: true,
                    read: () => object.userData.interaction?.target ?? '',
                    write: (value) => {
                        const state = ensure();
                        state.target = state.action === 'section' ? value.trim().replace(/^#/, '') : value.trim();
                        if (state.target) {
                            state.enabled = true;
                        }
                    }
                },
                {
                    label: 'Tooltip / Label', type: 'text', placeholder: 'Hover-Text / Barrierefreiheit',
                    read: () => object.userData.interaction?.label ?? '',
                    write: (value) => {
                        ensure().label = value.trim();
                    }
                }
            ]
        };
    }

}
