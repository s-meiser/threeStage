import {MathUtils, Vector2, Vector3} from 'three';

/**
 * Reusable scene-wide GPU wind engine supporting global wind and localized spherical force-fields
 * (origin + radius), with per-object 'receiveWind'opt-in for regular meshes, instanced scatter groups,
 * and procedural MeadowGrass assets.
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

    constructor() {
        this.active = WindSystem.DEFAULT_STATE.active;
        this.strength = WindSystem.DEFAULT_STATE.strength;
        this.speed = WindSystem.DEFAULT_STATE.speed;
        this.direction = WindSystem.DEFAULT_STATE.direction;
        this.turbulence = WindSystem.DEFAULT_STATE.turbulence;
        this.position = new Vector3(...WindSystem.DEFAULT_STATE.position);
        this.radius = WindSystem.DEFAULT_STATE.radius;

        this.uniforms = {
            uWindTime: {value: 0},
            uWindStrength: {value: 0},
            uWindSpeed: {value: this.speed},
            uWindDir: {value: new Vector2()},
            uWindTurbulence: {value: this.turbulence},
            uWindOrigin: {value: this.position.clone()},
            uWindRadius: {value: this.radius},
            uWindSunDir: {value: new Vector3(0.55, 0.65, 0.52).normalize()}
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
     * Synchronizes GPU shader uniforms from the current editable wind settings.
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
     * Binds or updates wind uniforms on a single Mesh or InstancedMesh (both standard and procedural grass).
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
            // Procedural MeadowGrass materials already integrate WindSystem uniforms natively
            if (mat.userData?.meadowGrassWindFactor) {
                if (shared?.has(mat) && mat.userData.meadowGrassWindFactor.value !== effectiveStrength) {
                    const cloned = this.cloneMeadowGrassMaterial(mat, effectiveStrength);
                    changedArray = true;
                    return cloned;
                }
                mat.userData.meadowGrassWindFactor.value = effectiveStrength;
                return mat;
            }

            if (mat.userData?.windObjectUniforms) {
                mat.userData.windObjectUniforms.uObjectWindStrength.value = effectiveStrength;
                return mat;
            }

            if (effectiveStrength <= 0) {
                return mat;
            }

            let target = mat;
            if (shared?.has(mat)) {
                target = mat.clone();
                changedArray = true;
            }
            this.patchStandardMaterial(target, mesh, effectiveStrength);
            return target;
        });

        if (changedArray) {
            mesh.material = Array.isArray(mesh.material) ? nextMaterials : nextMaterials[0];
        }
    }

    /**
     * Clones a shared MeadowGrass material with its own independent per-object wind multiplier uniform.
     * @param {import('three').Material} source Shared MeadowGrass material.
     * @param {number} effectiveStrength Initial object wind multiplier.
     * @returns {import('three').Material}
     */
    cloneMeadowGrassMaterial(source, effectiveStrength) {
        const cloned = source.clone();
        const factorUniform = {value: effectiveStrength};
        cloned.userData = {
            ...source.userData,
            meadowGrassWindFactor: factorUniform
        };
        if (typeof source.userData?.bindMeadowGrassShader === 'function') {
            source.userData.bindMeadowGrassShader(cloned, factorUniform);
        }
        return cloned;
    }

    /**
     * Injects generic height-anchored GPU wind vertex displacement into a Three.js material.
     * Works for both regular Meshes (GLB models, TreeA leaves) and InstancedMeshes (GLB scatter grass).
     * @param {import('three').Material} material Material instance to patch.
     * @param {import('three').Mesh} mesh Owning mesh used to determine vertical anchor bounds.
     * @param {number} effectiveStrength Initial object wind multiplier.
     */
    patchStandardMaterial(material, mesh, effectiveStrength) {
        mesh.geometry?.computeBoundingBox();
        const bounds = mesh.geometry?.boundingBox;
        const baseY = bounds ? bounds.min.y : 0;
        const height = bounds ? Math.max(bounds.max.y - bounds.min.y, 0.05) : 1;

        const objectUniforms = {
            uObjectWindStrength: {value: effectiveStrength},
            uObjectWindBaseY: {value: baseY},
            uObjectWindHeight: {value: height}
        };
        material.userData.windObjectUniforms = objectUniforms;

        const previousCompile = material.onBeforeCompile;
        const sharedUniforms = this.uniforms;
        material.onBeforeCompile = (shader, renderer) => {
            previousCompile?.call(material, shader, renderer);
            shader.uniforms.uWindTime = sharedUniforms.uWindTime;
            shader.uniforms.uWindStrength = sharedUniforms.uWindStrength;
            shader.uniforms.uWindSpeed = sharedUniforms.uWindSpeed;
            shader.uniforms.uWindDir = sharedUniforms.uWindDir;
            shader.uniforms.uWindTurbulence = sharedUniforms.uWindTurbulence;
            shader.uniforms.uWindOrigin = sharedUniforms.uWindOrigin;
            shader.uniforms.uWindRadius = sharedUniforms.uWindRadius;
            shader.uniforms.uObjectWindStrength = objectUniforms.uObjectWindStrength;
            shader.uniforms.uObjectWindBaseY = objectUniforms.uObjectWindBaseY;
            shader.uniforms.uObjectWindHeight = objectUniforms.uObjectWindHeight;

            shader.vertexShader = shader.vertexShader
                .replace(
                    '#include <common>',
                    `#include <common>
                    uniform float uWindTime;
                    uniform float uWindStrength;
                    uniform float uWindSpeed;
                    uniform vec2 uWindDir;
                    uniform float uWindTurbulence;
                    uniform vec3 uWindOrigin;
                    uniform float uWindRadius;
                    uniform float uObjectWindStrength;
                    uniform float uObjectWindBaseY;
                    uniform float uObjectWindHeight;`
                )
                .replace(
                    '#include <begin_vertex>',
                    `#include <begin_vertex>
                    float activeWind = uWindStrength * uObjectWindStrength;
                    if (activeWind > 0.0001) {
                        mat4 windModelMat = modelMatrix;
                        #ifdef USE_INSTANCING
                            windModelMat = modelMatrix * instanceMatrix;
                        #endif
                        vec3 windWorldPos = (windModelMat * vec4(transformed, 1.0)).xyz;

                        float zoneMask = uWindRadius > 0.001
                            ? smoothstep(uWindRadius, uWindRadius * 0.15, distance(windWorldPos, uWindOrigin))
                            : 1.0;

                        float windH = clamp((position.y - uObjectWindBaseY) / uObjectWindHeight, 0.0, 1.0);
                        float phase = dot(windWorldPos.xz, uWindDir) * 0.34 - uWindTime * uWindSpeed;
                        vec2 crossDir = vec2(-uWindDir.y, uWindDir.x);
                        float gust = sin(phase) * 0.55
                            + sin(phase * 0.47 + dot(windWorldPos.xz, crossDir) * 0.21) * 0.45;
                        float flutter = sin(uWindTime * 3.8 + windWorldPos.x * 4.1 + windWorldPos.z * 3.5)
                            * 0.18 * uWindTurbulence;
                        float sway = (0.35 + gust * (0.45 + 0.35 * uWindTurbulence) + flutter)
                            * activeWind * zoneMask;

                        float bend = windH * windH * uObjectWindHeight * sway * 0.45;
                        vec3 worldDir = vec3(uWindDir.x, 0.0, uWindDir.y);
                        vec3 localDir = vec3(
                            dot(windModelMat[0].xyz, worldDir),
                            dot(windModelMat[1].xyz, worldDir),
                            dot(windModelMat[2].xyz, worldDir)
                        );
                        float localLen = length(localDir);
                        if (localLen > 0.0001) {
                            transformed += (localDir / localLen) * bend;
                            transformed.y -= abs(bend) * 0.14;
                        }
                    }`
                );
        };
        const previousKey = material.customProgramCacheKey?.bind(material);
        material.customProgramCacheKey = () => `${previousKey ? previousKey() : ''}#threestage-wind-v1`;
        material.needsUpdate = true;
    }

}
