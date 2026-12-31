import {
    CanvasTexture,
    ClampToEdgeWrapping,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    NoColorSpace,
    TextureLoader
} from 'three';
import {
    DEFAULT_TERRAIN_MESH_MATERIAL,
    GROUND_TILE_SIZE,
    TERRAIN_MATERIAL_CATALOG_URL
} from '../Data/Constants.js';
import {GroundTexture} from '../Templates/Waldweg/Terrain/GroundTexture.js';
import {PbrTerrainMaterial} from './PbrTerrainMaterial.js';
import {Terrain} from './Terrain.js';

/**
 * Global registry and runtime controller for reusable PBR terrain texture templates.
 * Loads presets from `/build/materials/terrain/catalog.json` (with built-in fallback) and exposes
 * live TSL uniform & splat-mask tuning controls for any terrain mesh in the editor.
 */
export class TerrainMaterialCatalog {
    static BUILTIN_TEMPLATES = [
        {
            id: 'neutral-pbr',
            label: 'Neutral / Mal-Leinwand (PBR)',
            description: 'Leere, neutrale Grundfläche mit 3 bereiten PBR-Layern zum freien Bemalen per Boden-Pinsel.',
            presetUrl: '/build/materials/terrain/neutral-pbr.json'
        },
        {
            id: 'transparent-pbr',
            label: 'Transparent / Mal-Leinwand (PBR)',
            description: 'Vollständig transparente Grundfläche, auf der gemalte PBR-Layer mit weichen Rändern erscheinen.',
            presetUrl: '/build/materials/terrain/transparent-pbr.json'
        },
        {
            id: 'forest-floor-pbr',
            label: 'Waldboden (PBR-Basis)',
            description: 'Vollflächiger 100-%-Waldboden als Startbasis (wie in Unity/Unreal) zum freien Bemalen mit Pfad & Herbstlaub.',
            presetUrl: '/build/materials/terrain/forest-floor-pbr.json'
        },
        {
            id: 'waldweg-pbr',
            label: 'Waldboden & Pfad (PBR)',
            description: '3-Layer-PBR (Waldboden, steiniger Pfad & Herbstlaub) mit Height-Blending und Anti-Tiling.',
            presetUrl: '/build/materials/terrain/waldweg-pbr.json'
        }
    ];

    static BUILTIN_PRESETS = {
        'neutral-pbr': {
            id: 'neutral-pbr',
            label: 'Neutral / Mal-Leinwand (PBR)',
            description: 'Leere, neutrale Grundfläche mit 3 bereiten PBR-Layern zum freien Bemalen per Boden-Pinsel.',
            splatMode: 'blank',
            wireframeUnderlay: true,
            baseColor: '#6a6d72',
            tileSize: GROUND_TILE_SIZE,
            shader: {
                heightInfluence: 0.42,
                blendContrast: 0.22,
                antiTilingScale: 0.37,
                normalStrength: 1.0,
                macroStrength: 0.65
            },
            splat: {},
            layers: {
                ground: {
                    label: 'Waldboden',
                    diff: '/build/images/trail/pbr/forest_ground_01_diff.webp',
                    nor: '/build/images/trail/pbr/forest_ground_01_nor.webp',
                    rdh: '/build/images/trail/pbr/forest_ground_01_rdh.webp',
                    tileScale: 1.0,
                    tint: [0.92, 0.96, 0.88]
                },
                trail: {
                    label: 'Waldweg',
                    diff: '/build/images/trail/pbr/rocky_trail_diff.webp',
                    nor: '/build/images/trail/pbr/rocky_trail_nor.webp',
                    rdh: '/build/images/trail/pbr/rocky_trail_rdh.webp',
                    tileScale: 1.15,
                    tint: [1.05, 1.02, 0.96]
                },
                leaves: {
                    label: 'Herbstlaub',
                    diff: '/build/images/trail/pbr/forest_leaves_02_diff.webp',
                    nor: '/build/images/trail/pbr/forest_leaves_02_nor.webp',
                    rdh: '/build/images/trail/pbr/forest_leaves_02_rdh.webp',
                    tileScale: 1.35,
                    tint: [0.96, 0.92, 0.86]
                }
            }
        },
        'transparent-pbr': {
            id: 'transparent-pbr',
            label: 'Transparent / Mal-Leinwand (PBR)',
            description: 'Vollständig transparente Grundfläche, auf der gemalte PBR-Layer mit weichen Rändern erscheinen.',
            splatMode: 'blank',
            transparentBase: true,
            wireframeUnderlay: true,
            tileSize: GROUND_TILE_SIZE,
            shader: {
                heightInfluence: 0.42,
                blendContrast: 0.22,
                antiTilingScale: 0.37,
                normalStrength: 1.0,
                macroStrength: 0.65
            },
            splat: {},
            layers: {
                ground: {
                    label: 'Waldboden',
                    diff: '/build/images/trail/pbr/forest_ground_01_diff.webp',
                    nor: '/build/images/trail/pbr/forest_ground_01_nor.webp',
                    rdh: '/build/images/trail/pbr/forest_ground_01_rdh.webp',
                    tileScale: 1.0,
                    tint: [0.92, 0.96, 0.88]
                },
                trail: {
                    label: 'Waldweg',
                    diff: '/build/images/trail/pbr/rocky_trail_diff.webp',
                    nor: '/build/images/trail/pbr/rocky_trail_nor.webp',
                    rdh: '/build/images/trail/pbr/rocky_trail_rdh.webp',
                    tileScale: 1.15,
                    tint: [1.05, 1.02, 0.96]
                },
                leaves: {
                    label: 'Herbstlaub',
                    diff: '/build/images/trail/pbr/forest_leaves_02_diff.webp',
                    nor: '/build/images/trail/pbr/forest_leaves_02_nor.webp',
                    rdh: '/build/images/trail/pbr/forest_leaves_02_rdh.webp',
                    tileScale: 1.35,
                    tint: [0.96, 0.92, 0.86]
                }
            }
        },
        'forest-floor-pbr': {
            id: 'forest-floor-pbr',
            label: 'Waldboden (PBR-Basis)',
            description: 'Vollflächiger 100-%-Waldboden als Startbasis (wie in Unity/Unreal) zum freien Bemalen mit Pfad & Herbstlaub.',
            splatMode: 'ground',
            wireframeUnderlay: true,
            baseColor: '#6a6d72',
            tileSize: GROUND_TILE_SIZE,
            shader: {
                heightInfluence: 0.42,
                blendContrast: 0.22,
                antiTilingScale: 0.37,
                normalStrength: 1.0,
                macroStrength: 0.75
            },
            splat: {},
            layers: {
                ground: {
                    label: 'Waldboden',
                    diff: '/build/images/trail/pbr/forest_ground_01_diff.webp',
                    nor: '/build/images/trail/pbr/forest_ground_01_nor.webp',
                    rdh: '/build/images/trail/pbr/forest_ground_01_rdh.webp',
                    tileScale: 1.0,
                    tint: [0.92, 0.96, 0.88]
                },
                trail: {
                    label: 'Waldweg',
                    diff: '/build/images/trail/pbr/rocky_trail_diff.webp',
                    nor: '/build/images/trail/pbr/rocky_trail_nor.webp',
                    rdh: '/build/images/trail/pbr/rocky_trail_rdh.webp',
                    tileScale: 1.15,
                    tint: [1.05, 1.02, 0.96]
                },
                leaves: {
                    label: 'Herbstlaub',
                    diff: '/build/images/trail/pbr/forest_leaves_02_diff.webp',
                    nor: '/build/images/trail/pbr/forest_leaves_02_nor.webp',
                    rdh: '/build/images/trail/pbr/forest_leaves_02_rdh.webp',
                    tileScale: 1.35,
                    tint: [0.96, 0.92, 0.86]
                }
            }
        },
        'waldweg-pbr': {
            id: 'waldweg-pbr',
            label: 'Waldboden & Pfad (PBR)',
            description: '3-Layer-PBR (Waldboden, steiniger Pfad & Herbstlaub) mit Height-Blending und Anti-Tiling.',
            wireframeUnderlay: true,
            tileSize: GROUND_TILE_SIZE,
            shader: {
                heightInfluence: 0.42,
                blendContrast: 0.22,
                antiTilingScale: 0.37,
                normalStrength: 1.0,
                macroStrength: 1.0
            },
            splat: {
                trailWidth: 1.05,
                trailSoftness: 0.50,
                trailEdgeNoise: 0.78,
                leavesTreeX: 0.65,
                leavesTreeZ: -2.9,
                leavesTreeRadius: 9.5,
                leavesTreeStrength: 0.92,
                leavesShoulderStrength: 0.72,
                leavesForestStrength: 0.55
            },
            layers: {
                ground: {
                    label: 'Waldboden',
                    diff: '/build/images/trail/pbr/forest_ground_01_diff.webp',
                    nor: '/build/images/trail/pbr/forest_ground_01_nor.webp',
                    rdh: '/build/images/trail/pbr/forest_ground_01_rdh.webp',
                    tileScale: 1.0,
                    tint: [0.92, 0.96, 0.88]
                },
                trail: {
                    label: 'Waldweg',
                    diff: '/build/images/trail/pbr/rocky_trail_diff.webp',
                    nor: '/build/images/trail/pbr/rocky_trail_nor.webp',
                    rdh: '/build/images/trail/pbr/rocky_trail_rdh.webp',
                    tileScale: 1.15,
                    tint: [1.05, 1.02, 0.96]
                },
                leaves: {
                    label: 'Herbstlaub',
                    diff: '/build/images/trail/pbr/forest_leaves_02_diff.webp',
                    nor: '/build/images/trail/pbr/forest_leaves_02_nor.webp',
                    rdh: '/build/images/trail/pbr/forest_leaves_02_rdh.webp',
                    tileScale: 1.35,
                    tint: [0.96, 0.92, 0.86]
                }
            }
        }
    };

    /** @type {Array<{id: string, label: string, description?: string, presetUrl: string}>} */
    static catalogEntries = [...TerrainMaterialCatalog.BUILTIN_TEMPLATES];
    static catalogLoaded = false;
    /** @type {Map<string, object>} */
    static presetCache = new Map();
    /** @type {WeakMap<import('three').Mesh, object>} */
    static controllers = new WeakMap();
    /** Global default state for the PBR terrain wireframe helper grid across presets. */
    static globalWireframeUnderlay = true;

    constructor() {
        this.pbrTerrain = new PbrTerrainMaterial();
        this.groundTexture = new GroundTexture();
    }

    /**
     * Returns all currently known global terrain texture templates.
     * @returns {Array<{id: string, label: string, description?: string, presetUrl: string}>}
     */
    static listTemplates() {
        return TerrainMaterialCatalog.catalogEntries;
    }

    /**
     * Returns the live PBR terrain material controller attached to a terrain mesh, if any.
     * @param {import('three').Mesh | null | undefined} terrain Terrain mesh.
     * @returns {object | null}
     */
    static getController(terrain) {
        return terrain ? (TerrainMaterialCatalog.controllers.get(terrain) ?? null) : null;
    }

    /**
     * Registers a live PBR terrain material controller on a terrain mesh and syncs its wireframe grid.
     * @param {import('three').Mesh} terrain Terrain mesh.
     * @param {object} controller Live controller handle.
     */
    static registerController(terrain, controller) {
        if (terrain && controller) {
            controller.terrain = terrain;
            TerrainMaterialCatalog.controllers.set(terrain, controller);
            TerrainMaterialCatalog.syncWireframeUnderlay(
                terrain,
                Boolean(controller.config?.wireframeUnderlay),
                {overlay: !controller.transparentBase}
            );
        }
    }

    /**
     * Creates, updates, or hides a subtle wireframe helper mesh sharing the terrain's geometry.
     * On transparent PBR canvases it renders underneath (`overlay: false`) so painted PBR layers cover it cleanly;
     * on opaque PBR terrains it renders as a subtle overlay (`overlay: true`) above the surface.
     * @param {import('three').Mesh | null | undefined} terrain Active terrain mesh.
     * @param {boolean} visible Whether the wireframe helper grid should be visible.
     * @param {{overlay?: boolean}} [options] Placement mode relative to the terrain surface.
     */
    static syncWireframeUnderlay(terrain, visible, {overlay = false} = {}) {
        if (!terrain) {
            return;
        }
        let underlay = terrain.children.find((child) => child.userData?.isTerrainWireframeUnderlay) ?? null;
        if (!visible) {
            if (underlay) {
                underlay.visible = false;
            }
            return;
        }
        if (!underlay) {
            const material = new MeshBasicMaterial({
                color: 0x3b4048,
                wireframe: true,
                transparent: true,
                opacity: 0.42,
                depthWrite: false,
                polygonOffset: true,
                polygonOffsetFactor: 1,
                polygonOffsetUnits: 1
            });
            underlay = new Mesh(terrain.geometry, material);
            underlay.name = 'TerrainWireframeUnderlay';
            underlay.castShadow = false;
            underlay.receiveShadow = false;
            underlay.raycast = () => {};
            underlay.userData.isEditorHelper = true;
            underlay.userData.excludeFromBounds = true;
            underlay.userData.isTerrainWireframeUnderlay = true;
            underlay.userData.syncTerrainGeometry = true;
            terrain.add(underlay);
        } else if (underlay.geometry !== terrain.geometry) {
            underlay.geometry = terrain.geometry;
        }

        const mat = underlay.material;
        if (overlay) {
            underlay.position.y = 0.018;
            underlay.renderOrder = 2;
            mat.color.setHex(0x232830);
            mat.opacity = 0.24;
            mat.polygonOffsetFactor = -1;
            mat.polygonOffsetUnits = -1;
        } else {
            underlay.position.y = -0.015;
            underlay.renderOrder = -1;
            mat.color.setHex(0x3b4048);
            mat.opacity = 0.42;
            mat.polygonOffsetFactor = 1;
            mat.polygonOffsetUnits = 1;
        }
        mat.needsUpdate = true;
        underlay.visible = true;
    }

    /**
     * Removes and disposes any wireframe underlay helper attached to a terrain mesh.
     * @param {import('three').Mesh | null | undefined} terrain Active terrain mesh.
     */
    static removeWireframeUnderlay(terrain) {
        if (!terrain) {
            return;
        }
        const underlay = terrain.children.find((child) => child.userData?.isTerrainWireframeUnderlay);
        if (!underlay) {
            return;
        }
        underlay.removeFromParent();
        underlay.material?.dispose();
    }

    /**
     * Loads the global terrain texture catalog JSON (with safe built-in fallback).
     * @param {AbortSignal} [signal] Optional cancellation signal.
     * @returns {Promise<Array<{id: string, label: string, description?: string, presetUrl: string}>>}
     */
    async loadCatalog(signal) {
        if (TerrainMaterialCatalog.catalogLoaded) {
            return TerrainMaterialCatalog.catalogEntries;
        }
        try {
            const response = await fetch(TERRAIN_MATERIAL_CATALOG_URL, {signal});
            if (response.ok) {
                const payload = await response.json();
                if (Array.isArray(payload?.templates) && payload.templates.length > 0) {
                    TerrainMaterialCatalog.catalogEntries = payload.templates;
                }
                TerrainMaterialCatalog.catalogLoaded = true;
            }
        } catch (error) {
            if (signal?.aborted) {
                throw error;
            }
        }
        return TerrainMaterialCatalog.catalogEntries;
    }

    /**
     * Loads and caches a terrain texture preset JSON by ID (with built-in fallback).
     * @param {string} presetId Template identifier (e.g. 'waldweg-pbr').
     * @param {AbortSignal} [signal] Optional cancellation signal.
     * @returns {Promise<object>}
     */
    async loadPreset(presetId, signal) {
        if (TerrainMaterialCatalog.presetCache.has(presetId)) {
            return structuredClone(TerrainMaterialCatalog.presetCache.get(presetId));
        }
        await this.loadCatalog(signal);
        const entry = TerrainMaterialCatalog.catalogEntries.find((item) => item.id === presetId);
        if (entry?.presetUrl) {
            try {
                const response = await fetch(entry.presetUrl, {signal});
                if (response.ok) {
                    const preset = await response.json();
                    TerrainMaterialCatalog.presetCache.set(presetId, preset);
                    return structuredClone(preset);
                }
            } catch (error) {
                if (signal?.aborted) {
                    throw error;
                }
            }
        }
        const fallback = TerrainMaterialCatalog.BUILTIN_PRESETS[presetId];
        if (!fallback) {
            throw new Error(`Unbekanntes Terrain-Textur-Template: ${presetId}`);
        }
        return structuredClone(fallback);
    }

    /**
     * Loads a single PBR layer triplet (diff, nor, rdh) in parallel.
     * @param {TextureLoader} loader Shared Three.js texture loader.
     * @param {{diff: string, nor: string, rdh: string}} urls Texture URLs.
     * @returns {Promise<{diff: import('three').Texture, nor: import('three').Texture, rdh: import('three').Texture}>}
     */
    async loadLayerSet(loader, urls) {
        const [diff, nor, rdh] = await Promise.all([
            loader.loadAsync(urls.diff),
            loader.loadAsync(urls.nor),
            loader.loadAsync(urls.rdh)
        ]);
        return {diff, nor, rdh};
    }

    /**
     * Creates a uniform RGBA splat texture (`[r, g, b, 128]`) for blank or single-layer base PBR terrains.
     * @param {[number, number, number]} [fill=[0, 0, 0]] Initial RGB layer weights in `0..255`.
     * @param {number} [resolution=512] Square canvas resolution.
     * @returns {CanvasTexture}
     */
    createSolidSplatTexture(fill = [0, 0, 0], resolution = 512) {
        const canvas = document.createElement('canvas');
        canvas.width = resolution;
        canvas.height = resolution;
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        const imageData = ctx.createImageData(resolution, resolution);
        const {data} = imageData;
        const [r, g, b] = fill;
        for (let i = 0; i < data.length; i += 4) {
            data[i] = r;
            data[i + 1] = g;
            data[i + 2] = b;
            data[i + 3] = 128;
        }
        ctx.putImageData(imageData, 0, 0);
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = NoColorSpace;
        texture.wrapS = ClampToEdgeWrapping;
        texture.wrapT = ClampToEdgeWrapping;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Creates an empty RGBA splat texture (R=0, G=0, B=0, A=128) for a neutral or transparent PBR canvas.
     * @param {number} [resolution=512] Square canvas resolution.
     * @returns {CanvasTexture}
     */
    createBlankSplatTexture(resolution = 512) {
        return this.createSolidSplatTexture([0, 0, 0], resolution);
    }

    /**
     * Builds the initial splat texture for the given preset mode (`blank`, `ground`, or `procedural`).
     * @param {'blank' | 'ground' | 'procedural'} splatMode Splat initialization mode.
     * @param {{width: number, depth: number}} size Terrain dimensions in meters.
     * @param {object} splatConfig Procedural splat parameters.
     * @param {number} centerZ Terrain Z center offset.
     * @returns {CanvasTexture}
     */
    buildSplatForMode(splatMode, size, splatConfig, centerZ) {
        if (splatMode === 'blank') {
            return this.createBlankSplatTexture(512);
        }
        if (splatMode === 'ground') {
            return this.createSolidSplatTexture([0, 255, 0], 512);
        }
        return this.groundTexture.createSplatTexture(size, {
            ...splatConfig,
            centerZ,
            resolution: 512
        });
    }

    /**
     * Builds a ready-to-render 3-layer PBR material and live tuning controller from a global preset ID.
     * @param {string} presetId Template identifier.
     * @param {{width: number, depth: number}} size Initial terrain dimensions in meters.
     * @param {number} centerZ Terrain Z center offset.
     * @param {AbortSignal} [signal] Optional abort signal.
     * @returns {Promise<{material: import('three/webgpu').MeshStandardNodeMaterial, controller: object}>}
     */
    async createPresetMaterial(presetId, {width, depth}, centerZ, signal) {
        const preset = await this.loadPreset(presetId, signal);
        const loader = new TextureLoader();
        const [groundSet, trailSet, leavesSet] = await Promise.all([
            this.loadLayerSet(loader, preset.layers.ground),
            this.loadLayerSet(loader, preset.layers.trail),
            this.loadLayerSet(loader, preset.layers.leaves)
        ]);

        if (signal?.aborted) {
            for (const set of [groundSet, trailSet, leavesSet]) {
                set.diff.dispose();
                set.nor.dispose();
                set.rdh.dispose();
            }
            signal.throwIfAborted();
        }

        const tileSize = preset.tileSize ?? GROUND_TILE_SIZE;
        groundSet.diff.repeat.set(width / tileSize, depth / tileSize);

        const transparentBase = Boolean(preset.transparentBase);
        const defaults = {
            shader: {...PbrTerrainMaterial.DEFAULT_SHADER, ...(preset.shader ?? {})},
            splat: {...(preset.splat ?? {})},
            tileScales: {
                ground: preset.layers.ground.tileScale ?? 1.0,
                trail: preset.layers.trail.tileScale ?? 1.15,
                leaves: preset.layers.leaves.tileScale ?? 1.35
            },
            wireframeUnderlay: preset.wireframeUnderlay !== undefined
                ? Boolean(preset.wireframeUnderlay)
                : true
        };
        const config = structuredClone(defaults);
        config.wireframeUnderlay = TerrainMaterialCatalog.globalWireframeUnderlay;
        const currentSize = {width, depth};

        const splatMode = preset.splatMode === 'blank' || preset.splatMode === 'ground'
            ? preset.splatMode
            : 'procedural';
        const splatMap = this.buildSplatForMode(splatMode, currentSize, config.splat, centerZ);
        const overviewMap = this.groundTexture.createGroundTexture(groundSet.diff.image, currentSize, 512);

        const material = this.pbrTerrain.createMaterial({
            name: preset.label ?? 'PBR Waldboden',
            splatMap,
            overviewMap,
            repeatReference: groundSet.diff,
            shader: config.shader,
            baseColor: preset.baseColor ?? DEFAULT_TERRAIN_MESH_MATERIAL.color,
            transparentBase,
            layers: {
                ground: {
                    ...groundSet,
                    tileScale: config.tileScales.ground,
                    tint: preset.layers.ground.tint
                },
                trail: {
                    ...trailSet,
                    tileScale: config.tileScales.trail,
                    tint: preset.layers.trail.tint
                },
                leaves: {
                    ...leavesSet,
                    tileScale: config.tileScales.leaves,
                    tint: preset.layers.leaves.tint
                }
            }
        });

        const uniforms = PbrTerrainMaterial.getUniforms(material);
        const controller = {
            presetId: preset.id ?? presetId,
            presetLabel: preset.label ?? presetId,
            splatMode,
            transparentBase,
            splatPainted: false,
            splatVersion: 1,
            layerLabels: {
                ground: preset.layers.ground.label ?? 'Waldboden',
                trail: preset.layers.trail.label ?? 'Waldweg',
                leaves: preset.layers.leaves.label ?? 'Herbstlaub'
            },
            config,
            defaults,
            material,
            splatMap,
            syncShaderUniforms: () => {
                if (!uniforms) {
                    return;
                }
                uniforms.uGroundTileScale.value = Math.max(0.05, Number(config.tileScales.ground) || 1);
                uniforms.uTrailTileScale.value = Math.max(0.05, Number(config.tileScales.trail) || 1);
                uniforms.uLeavesTileScale.value = Math.max(0.05, Number(config.tileScales.leaves) || 1);
                uniforms.uHeightInfluence.value = Math.max(0, Number(config.shader.heightInfluence) || 0);
                uniforms.uBlendContrast.value = Math.max(0.02, Number(config.shader.blendContrast) || 0.22);
                uniforms.uAntiTilingScale.value = Math.max(0.01, Number(config.shader.antiTilingScale) || 0.37);
                uniforms.uNormalStrength.value = Math.max(0, Number(config.shader.normalStrength) || 0);
                uniforms.uMacroStrength.value = Math.max(0, Number(config.shader.macroStrength) || 0);
            },
            rebuildSplat: (nextSize = null) => {
                if (nextSize) {
                    currentSize.width = nextSize.width;
                    currentSize.depth = nextSize.depth;
                }
                const updated = this.buildSplatForMode(splatMode, currentSize, config.splat, centerZ);
                splatMap.image = updated.image;
                splatMap.needsUpdate = true;
                controller.splatPainted = false;
                controller.splatVersion += 1;
                updated.dispose();
            },
            setWireframeUnderlay: (enabled) => {
                const active = Boolean(enabled);
                config.wireframeUnderlay = active;
                TerrainMaterialCatalog.globalWireframeUnderlay = active;
                TerrainMaterialCatalog.syncWireframeUnderlay(controller.terrain, active, {overlay: !transparentBase});
            },
            resetDefaults: () => {
                Object.assign(config.shader, defaults.shader);
                Object.assign(config.splat, defaults.splat);
                Object.assign(config.tileScales, defaults.tileScales);
                config.wireframeUnderlay = defaults.wireframeUnderlay;
                TerrainMaterialCatalog.globalWireframeUnderlay = defaults.wireframeUnderlay;
                controller.syncShaderUniforms();
                controller.rebuildSplat();
                TerrainMaterialCatalog.syncWireframeUnderlay(
                    controller.terrain,
                    config.wireframeUnderlay,
                    {overlay: !transparentBase}
                );
            }
        };

        return {material, controller};
    }

    /**
     * Switches a live terrain mesh to any registered global PBR texture template (or back to default flat wireframe).
     * @param {import('three').Mesh} terrain Active terrain mesh.
     * @param {string} presetId Target preset ID or `'default'`.
     * @param {AbortSignal} [signal] Optional cancellation signal.
     * @returns {Promise<void>}
     */
    async applyPreset(terrain, presetId, signal) {
        if (!terrain) {
            return;
        }
        const previousMaterial = terrain.material;
        const disposePrevious = () => {
            if (!previousMaterial) {
                return;
            }
            for (const value of Object.values(previousMaterial)) {
                if (value?.isTexture) {
                    value.dispose();
                }
            }
            previousMaterial.dispose();
        };

        if (!presetId || presetId === 'default') {
            TerrainMaterialCatalog.controllers.delete(terrain);
            TerrainMaterialCatalog.removeWireframeUnderlay(terrain);
            terrain.material = new MeshStandardMaterial({...DEFAULT_TERRAIN_MESH_MATERIAL});
            disposePrevious();
            return;
        }

        const params = terrain.geometry?.parameters ?? {};
        const width = params.width ?? 112;
        const depth = params.height ?? 112;
        const profile = Terrain.terrainProfiles.get(terrain);
        const centerZ = profile?.centerZ ?? 0;

        const {material, controller} = await this.createPresetMaterial(presetId, {width, depth}, centerZ, signal);
        if (signal?.aborted) {
            material.dispose();
            return;
        }
        terrain.material = material;
        TerrainMaterialCatalog.registerController(terrain, controller);
        disposePrevious();
    }

    /**
     * Encodes the active PBR terrain splat canvas as a lossless PNG data URL.
     * @param {import('three').Mesh | null | undefined} terrain Active terrain mesh.
     * @returns {string | null}
     */
    static exportSplatDataUrl(terrain) {
        const canvas = TerrainMaterialCatalog.getController(terrain)?.splatMap?.image;
        if (!canvas || typeof canvas.toDataURL !== 'function') {
            return null;
        }
        return canvas.toDataURL('image/png');
    }

    /**
     * Encodes the active PBR terrain splat canvas as a lossless PNG Blob for ZIP archiving.
     * @param {import('three').Mesh | null | undefined} terrain Active terrain mesh.
     * @returns {Promise<Blob | null>}
     */
    static exportSplatBlob(terrain) {
        const canvas = TerrainMaterialCatalog.getController(terrain)?.splatMap?.image;
        if (!canvas || typeof canvas.toBlob !== 'function') {
            return Promise.resolve(null);
        }
        return new Promise((resolve) => {
            canvas.toBlob((blob) => resolve(blob), 'image/png');
        });
    }

    /**
     * Loads a lossless PNG splat mask from a data URL or fetchable URL onto the terrain's live splat canvas.
     * @param {import('three').Mesh | null | undefined} terrain Active terrain mesh.
     * @param {string} url PNG data URL or asset URL.
     * @param {AbortSignal} [signal] Optional cancellation signal.
     * @returns {Promise<boolean>} True when pixels were applied.
     */
    static async restoreSplatFromUrl(terrain, url, signal) {
        const controller = TerrainMaterialCatalog.getController(terrain);
        const canvas = controller?.splatMap?.image;
        if (!controller || !canvas || typeof canvas.getContext !== 'function' || !url) {
            return false;
        }
        signal?.throwIfAborted();
        const image = await new Promise((resolve, reject) => {
            const img = new Image();
            const onAbort = () => {
                img.src = '';
                reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
            };
            if (signal) {
                signal.addEventListener('abort', onAbort, {once: true});
            }
            img.onload = () => {
                signal?.removeEventListener('abort', onAbort);
                resolve(img);
            };
            img.onerror = () => {
                signal?.removeEventListener('abort', onAbort);
                reject(new Error('Gespeicherte Terrain-Splat-Maske konnte nicht geladen werden.'));
            };
            img.src = url;
        });
        signal?.throwIfAborted();
        const ctx = canvas.getContext('2d', {willReadFrequently: true});
        const previousOp = ctx.globalCompositeOperation;
        ctx.globalCompositeOperation = 'copy';
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        ctx.globalCompositeOperation = previousOp;
        controller.splatMap.needsUpdate = true;
        controller.splatPainted = true;
        controller.splatVersion += 1;
        return true;
    }

    /**
     * Serializes the active PBR terrain material preset, shader/splat config, and optional painted splat PNG.
     * @param {import('three').Mesh | null | undefined} terrain Active terrain mesh.
     * @param {{includeSplatDataUrl?: boolean}} [options] Serialization options.
     * @returns {{presetId: string, config: object, splatDataUrl?: string} | null}
     */
    static snapshotMaterial(terrain, {includeSplatDataUrl = false} = {}) {
        const controller = TerrainMaterialCatalog.getController(terrain);
        if (!controller) {
            return null;
        }
        const snapshot = {
            presetId: controller.presetId,
            config: structuredClone(controller.config)
        };
        if (includeSplatDataUrl && controller.splatPainted) {
            const dataUrl = TerrainMaterialCatalog.exportSplatDataUrl(terrain);
            if (dataUrl) {
                snapshot.splatDataUrl = dataUrl;
            }
        }
        return snapshot;
    }

    /**
     * Restores a serialized PBR terrain preset, its live shader/splat config, and any hand-painted splat mask.
     * @param {import('three').Mesh | null | undefined} terrain Active terrain mesh.
     * @param {{presetId?: string, config?: object, splatDataUrl?: string, splatMapUrl?: string} | null} state Saved material state.
     * @param {AbortSignal} [signal] Optional cancellation signal.
     * @returns {Promise<boolean>}
     */
    async restoreMaterial(terrain, state, signal) {
        if (!terrain || !state || typeof state !== 'object') {
            return false;
        }
        if (typeof state.presetId === 'string' && state.presetId.trim().length > 0) {
            const currentId = TerrainMaterialCatalog.getController(terrain)?.presetId ?? 'default';
            if (currentId !== state.presetId) {
                await this.applyPreset(terrain, state.presetId, signal);
            }
        }
        signal?.throwIfAborted();
        const controller = TerrainMaterialCatalog.getController(terrain);
        if (!controller) {
            return false;
        }
        if (state.config && typeof state.config === 'object') {
            if (state.config.shader && typeof state.config.shader === 'object') {
                Object.assign(controller.config.shader, state.config.shader);
            }
            if (state.config.splat && typeof state.config.splat === 'object') {
                Object.assign(controller.config.splat, state.config.splat);
            }
            if (state.config.tileScales && typeof state.config.tileScales === 'object') {
                Object.assign(controller.config.tileScales, state.config.tileScales);
            }
            controller.syncShaderUniforms();
            if (typeof state.config.wireframeUnderlay === 'boolean') {
                controller.setWireframeUnderlay?.(state.config.wireframeUnderlay);
            }
        }

        const splatSource = state.splatDataUrl ?? state.splatMapUrl ?? null;
        if (typeof splatSource === 'string' && splatSource.length > 0) {
            await TerrainMaterialCatalog.restoreSplatFromUrl(terrain, splatSource, signal);
        } else if (controller.splatMode === 'procedural' && state.config?.splat) {
            controller.rebuildSplat();
        }
        return true;
    }

}
