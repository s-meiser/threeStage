import {MathUtils, Vector2, Vector3} from 'three';
import {
    MeshBasicNodeMaterial,
    MeshLambertNodeMaterial,
    MeshPhongNodeMaterial,
    MeshPhysicalNodeMaterial,
    MeshStandardNodeMaterial
} from 'three/webgpu';
import {
    abs,
    clamp,
    distance,
    dot,
    float,
    Fn,
    If,
    length,
    max,
    modelWorldMatrix,
    modelWorldMatrixInverse,
    positionGeometry,
    positionLocal,
    select,
    sin,
    smoothstep,
    uniform,
    vec2,
    vec3,
    vec4
} from 'three/tsl';

/**
 * Reusable scene-wide GPU wind engine powered by Three Shading Language (TSL) supporting global wind
 * and localized spherical force-fields (origin + radius), with per-object 'receiveWind' opt-in for
 * regular meshes, instanced scatter groups, and procedural MeadowGrass assets.
 */
export class WindSystem {
    static DEFAULT_STATE = {
        active: false,
        strength: 0.25,
        speed: 1.45,
        direction: 25,
        turbulence: 0.55,
        position: [0, 0, 0],
        radius: 0
    };

    static NODE_MATERIAL_CLASSES = {
        MeshStandardMaterial: MeshStandardNodeMaterial,
        MeshPhysicalMaterial: MeshPhysicalNodeMaterial,
        MeshBasicMaterial: MeshBasicNodeMaterial,
        MeshLambertMaterial: MeshLambertNodeMaterial,
        MeshPhongMaterial: MeshPhongNodeMaterial
    };

    /**
     * Stores per-material TSL wind uniform bindings outside userData so NodeMaterial.clone() stays JSON-safe.
     * @type {WeakMap<import('three').Material, object>}
     */
    static materialBindings = new WeakMap();

    /**
     * Registers a TSL wind binding for a material instance.
     * @param {import('three').Material} material Bound material.
     * @param {object} binding Wind binding metadata.
     */
    static registerMaterialBinding(material, binding) {
        WindSystem.materialBindings.set(material, binding);
    }

    /**
     * Returns the registered TSL wind binding for a material, if any.
     * @param {import('three').Material} material Candidate material.
     * @returns {object | undefined}
     */
    static getMaterialBinding(material) {
        return WindSystem.materialBindings.get(material);
    }

    constructor() {
        this.active = WindSystem.DEFAULT_STATE.active;
        this.strength = WindSystem.DEFAULT_STATE.strength;
        this.speed = WindSystem.DEFAULT_STATE.speed;
        this.direction = WindSystem.DEFAULT_STATE.direction;
        this.turbulence = WindSystem.DEFAULT_STATE.turbulence;
        this.position = new Vector3(...WindSystem.DEFAULT_STATE.position);
        this.radius = WindSystem.DEFAULT_STATE.radius;

        this.uniforms = {
            uWindTime: uniform(0),
            uWindStrength: uniform(0),
            uWindSpeed: uniform(this.speed),
            uWindDir: uniform(new Vector2()),
            uWindTurbulence: uniform(this.turbulence),
            uWindOrigin: uniform(this.position.clone()),
            uWindRadius: uniform(this.radius),
            uWindSunDir: uniform(new Vector3(0.55, 0.65, 0.52).normalize())
        };
        this.syncUniforms();
    }

    /**
     * Resets all global wind parameters back to defaults (disabled by default).
     */
    reset() {
        this.restoreState(WindSystem.DEFAULT_STATE);
    }

    /**
     * Synchronizes GPU TSL uniforms from the current editable wind settings.
     */
    syncUniforms() {
        const radians = MathUtils.degToRad(Number.isFinite(this.direction) ? this.direction : 0);
        this.uniforms.uWindStrength.value = this.active ? Math.max(0, Number(this.strength) || 0) : 0;
        this.uniforms.uWindSpeed.value = Math.max(0.05, Number(this.speed) || 1.45);
        this.uniforms.uWindDir.value.set(Math.cos(radians), Math.sin(radians));
        this.uniforms.uWindTurbulence.value = MathUtils.clamp(Number(this.turbulence) || 0, 0, 1);
        this.uniforms.uWindOrigin.value.copy(this.position);
        this.uniforms.uWindRadius.value = Math.max(0, Number(this.radius) || 0);
    }

    /**
     * Advances the shared GPU wind clock in seconds.
     * @param {number} timeSeconds Elapsed animation time in seconds.
     */
    update(timeSeconds) {
        this.syncUniforms();
        this.uniforms.uWindTime.value = timeSeconds;
    }

    /**
     * Updates the normalized directional sun vector shared with grass translucency shaders.
     * @param {Vector3 | null} sunDirection Normalized world-space sun direction.
     */
    setSunDirection(sunDirection) {
        if (sunDirection) {
            this.uniforms.uWindSunDir.value.copy(sunDirection).normalize();
        }
    }

    /**
     * Returns whether continuous animation frames should run for active wind.
     * @returns {boolean}
     */
    get isAnimated() {
        return Boolean(this.active) && (Number(this.strength) || 0) > 0.0001;
    }

    /**
     * Returns a plain JSON-serializable snapshot of the global wind configuration.
     * @returns {{active: boolean, strength: number, speed: number, direction: number, turbulence: number, position: number[], radius: number}}
     */
    snapshotState() {
        return {
            active: Boolean(this.active),
            strength: this.strength,
            speed: this.speed,
            direction: this.direction,
            turbulence: this.turbulence,
            position: this.position.toArray(),
            radius: this.radius
        };
    }

    /**
     * Restores global wind settings from a saved environment snapshot (or defaults if omitted).
     * @param {object | null | undefined} state Saved wind configuration.
     */
    restoreState(state) {
        const defaults = WindSystem.DEFAULT_STATE;
        const source = state && typeof state === 'object' ? state : defaults;
        this.active = Boolean(source.active ?? defaults.active);
        this.strength = Number.isFinite(source.strength) ? Math.max(0, source.strength) : defaults.strength;
        this.speed = Number.isFinite(source.speed) ? Math.max(0.05, source.speed) : defaults.speed;
        this.direction = Number.isFinite(source.direction) ? source.direction : defaults.direction;
        this.turbulence = Number.isFinite(source.turbulence)
            ? MathUtils.clamp(source.turbulence, 0, 1)
            : defaults.turbulence;
        if (Array.isArray(source.position) && source.position.length === 3
            && source.position.every((value) => Number.isFinite(value))) {
            this.position.fromArray(source.position);
        } else {
            this.position.fromArray(defaults.position);
        }
        this.radius = Number.isFinite(source.radius) ? Math.max(0, source.radius) : defaults.radius;
        this.syncUniforms();
    }

    /**
     * Validates an optional serialized wind section from environment.json.
     * @param {unknown} state Candidate wind object.
     * @returns {boolean}
     */
    isValidState(state) {
        if (state === undefined) {
            return true;
        }
        if (!state || typeof state !== 'object' || Array.isArray(state)) {
            return false;
        }
        return typeof state.active === 'boolean'
            && Number.isFinite(state.strength) && state.strength >= 0
            && Number.isFinite(state.speed) && state.speed > 0
            && Number.isFinite(state.direction)
            && Number.isFinite(state.turbulence) && state.turbulence >= 0 && state.turbulence <= 1
            && Array.isArray(state.position) && state.position.length === 3
            && state.position.every((value) => Number.isFinite(value))
            && Number.isFinite(state.radius) && state.radius >= 0;
    }

    /**
     * Validates an optional per-object wind metadata record stored in objects.json.
     * @param {unknown} wind Candidate per-object wind setting.
     * @returns {boolean}
     */
    isValidObjectWind(wind) {
        if (wind === undefined) {
            return true;
        }
        if (!wind || typeof wind !== 'object' || Array.isArray(wind)) {
            return false;
        }
        return typeof wind.receive === 'boolean'
            && (wind.strength === undefined || (Number.isFinite(wind.strength) && wind.strength >= 0));
    }

    /**
     * Walks a scene subtree and applies effective per-object wind uniforms to all descendant meshes.
     * Child nodes inherit an enabled parent's wind unless explicitly overridden with receive: false.
     * @param {import('three').Object3D | null} root Root object to synchronize.
     * @param {WeakSet<object> | null} [shared=null] Shared resource registry for safe copy-on-write cloning.
     * @param {boolean} [inheritedReceive=false] Whether an ancestor enabled wind reception.
     * @param {number} [inheritedStrength=1] Effective wind multiplier inherited from ancestors.
     */
    syncObjectTree(root, shared = null, inheritedReceive = false, inheritedStrength = 1) {
        if (!root) {
            return;
        }
        const local = root.userData?.wind;
        const receive = typeof local?.receive === 'boolean' ? local.receive : inheritedReceive;
        const localStrength = Number.isFinite(local?.strength) ? Math.max(0, local.strength) : 1;
        const effectiveStrength = receive ? inheritedStrength * localStrength : 0;

        if (root.isMesh) {
            this.applyMeshWind(root, effectiveStrength, shared);
        }

        for (const child of root.children) {
            this.syncObjectTree(child, shared, receive, receive ? effectiveStrength : 1);
        }
    }

    /**
     * Binds or updates TSL wind uniforms on a single Mesh or InstancedMesh (standard and procedural grass).
     * @param {import('three').Mesh} mesh Target mesh or instanced mesh.
     * @param {number} effectiveStrength Effective local wind multiplier (0 disables wind on this mesh).
     * @param {WeakSet<object> | null} [shared=null] Shared resource set to clone materials before patching.
     */
    applyMeshWind(mesh, effectiveStrength, shared = null) {
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        let changedArray = false;

        const nextMaterials = materials.map((mat) => {
            if (!mat) {
                return mat;
            }
            const binding = WindSystem.materialBindings.get(mat);

            if (binding?.kind === 'meadowGrass') {
                const needsIsolation = Boolean(shared?.has(mat) || (binding.owner && binding.owner !== mesh));
                if (needsIsolation) {
                    if (binding.strengthUniform.value === effectiveStrength) {
                        return mat;
                    }
                    const cloned = mat.clone();
                    const factorUniform = uniform(effectiveStrength);
                    binding.rebind(cloned, factorUniform, mesh);
                    changedArray = true;
                    return cloned;
                }
                if (!binding.owner && !shared?.has(mat)) {
                    binding.owner = mesh;
                }
                binding.strengthUniform.value = effectiveStrength;
                return mat;
            }

            if (binding?.kind === 'generic' && binding.windSystem === this) {
                const needsIsolation = Boolean(shared?.has(mat) || (binding.owner && binding.owner !== mesh));
                if (needsIsolation) {
                    if (binding.strengthUniform.value === effectiveStrength) {
                        return mat;
                    }
                    const cloned = mat.clone();
                    this.attachGenericWindNode(cloned, mesh, effectiveStrength);
                    changedArray = true;
                    return cloned;
                }
                if (!binding.owner && !shared?.has(mat)) {
                    binding.owner = mesh;
                }
                binding.strengthUniform.value = effectiveStrength;
                return mat;
            }

            if (effectiveStrength <= 0) {
                return mat;
            }

            const target = this.createWritableNodeMaterial(mat, shared);
            this.attachGenericWindNode(target, mesh, effectiveStrength);
            if (target !== mat) {
                changedArray = true;
            }
            return target;
        });

        if (changedArray) {
            mesh.material = Array.isArray(mesh.material) ? nextMaterials : nextMaterials[0];
        }
    }

    /**
     * Converts a classic Three.js Material into its matching NodeMaterial (or clones a shared NodeMaterial).
     * @param {import('three').Material} material Source material.
     * @param {WeakSet<object> | null} shared Shared resource registry.
     * @returns {import('three/webgpu').NodeMaterial}
     */
    createWritableNodeMaterial(material, shared) {
        if (material.isNodeMaterial) {
            return shared?.has(material) ? material.clone() : material;
        }
        const NodeMaterialClass = WindSystem.NODE_MATERIAL_CLASSES[material.type] ?? MeshStandardNodeMaterial;
        return new NodeMaterialClass().copy(material);
    }

    /**
     * Attaches height-anchored TSL wind vertex displacement to a NodeMaterial.
     * Works seamlessly for both regular Meshes (GLB models, TreeA leaves) and InstancedMeshes (scatter grass).
     * @param {import('three/webgpu').NodeMaterial} material Target node material.
     * @param {import('three').Mesh} mesh Owning mesh used to determine vertical anchor bounds.
     * @param {number} effectiveStrength Initial per-object wind multiplier.
     */
    attachGenericWindNode(material, mesh, effectiveStrength) {
        mesh.geometry?.computeBoundingBox();
        const bounds = mesh.geometry?.boundingBox;
        const baseY = bounds ? bounds.min.y : 0;
        const height = bounds ? Math.max(bounds.max.y - bounds.min.y, 0.05) : 1;

        const strengthUniform = uniform(effectiveStrength);
        const baseYUniform = uniform(baseY);
        const heightUniform = uniform(height);

        const {
            uWindTime,
            uWindStrength,
            uWindSpeed,
            uWindDir,
            uWindTurbulence,
            uWindOrigin,
            uWindRadius
        } = this.uniforms;

        material.positionNode = Fn(() => {
            const pos = positionLocal.toVar();
            const activeWind = uWindStrength.mul(strengthUniform);

            If(activeWind.greaterThan(0.0001), () => {
                const worldPos = modelWorldMatrix.mul(vec4(pos, 1.0)).xyz;
                const distToOrigin = distance(worldPos, uWindOrigin);
                const safeRadius = max(uWindRadius, 0.001);
                const falloff = float(1.0).sub(smoothstep(safeRadius.mul(0.15), safeRadius, distToOrigin));
                const zoneMask = select(uWindRadius.greaterThan(0.001), falloff, float(1.0));

                const windH = clamp(positionGeometry.y.sub(baseYUniform).div(heightUniform), 0.0, 1.0);
                const phase = dot(worldPos.xz, uWindDir).mul(0.34).sub(uWindTime.mul(uWindSpeed));
                const crossDir = vec2(uWindDir.y.negate(), uWindDir.x);
                const gust = sin(phase).mul(0.55)
                    .add(sin(phase.mul(0.47).add(dot(worldPos.xz, crossDir).mul(0.21))).mul(0.45));
                const flutter = sin(
                    uWindTime.mul(3.8).add(worldPos.x.mul(4.1)).add(worldPos.z.mul(3.5))
                ).mul(0.18).mul(uWindTurbulence);
                const sway = float(0.35)
                    .add(gust.mul(float(0.45).add(uWindTurbulence.mul(0.35))))
                    .add(flutter)
                    .mul(activeWind)
                    .mul(zoneMask);

                const bend = windH.mul(windH).mul(heightUniform).mul(sway).mul(0.45);
                const worldDir = vec3(uWindDir.x, 0.0, uWindDir.y);
                const localDirRaw = modelWorldMatrixInverse.mul(vec4(worldDir, 0.0)).xyz;
                const localDirLen = length(localDirRaw);

                If(localDirLen.greaterThan(0.0001), () => {
                    const localDir = localDirRaw.div(localDirLen);
                    pos.addAssign(localDir.mul(bend));
                    pos.y.subAssign(abs(bend).mul(0.14));
                });
            });

            return pos;
        })();

        WindSystem.registerMaterialBinding(material, {
            kind: 'generic',
            windSystem: this,
            strengthUniform,
            owner: mesh
        });
        material.needsUpdate = true;
    }

}
