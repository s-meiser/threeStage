import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    Group,
    MathUtils,
    Mesh,
    NormalBlending
} from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {
    abs,
    attribute,
    clamp,
    dot,
    float,
    floor,
    Fn,
    fract,
    length,
    mix,
    normalView,
    positionViewDirection,
    pow,
    sin,
    smoothstep,
    uniform,
    uv,
    vec2,
    vec3,
    vec4
} from 'three/tsl';

/**
 * Procedural, highly customizable 3D multi-layered volumetric nebula cloud asset.
 * Stacks multiple tilted, noise-warped soft cloud slices into a single draw-call BufferGeometry
 * driven by a live GPU TSL shader with real-time Inspector modulation (colors, density, layers,
 * turbulence, coverage, softness, blend mode, spread, thickness, and seed).
 */
export class NebulaCloud {
    static DEFAULT_CONFIG = {
        coreColor: '#5ecbff',
        edgeColor: '#173b73',
        opacity: 0.55,
        layers: 12,
        spreadX: 28,
        spreadZ: 24,
        thickness: 6,
        tilt: 26,
        frequency: 2.6,
        turbulence: 1.15,
        coverage: 0.54,
        softness: 0.62,
        blending: 'additive',
        seed: 1042
    };

    static PRESETS = new Map([
        ['cyan-nebula', {
            label: 'Ionisierter Cyan-Nebel',
            coreColor: '#67d8ff',
            edgeColor: '#12396e',
            opacity: 0.52,
            layers: 12,
            spreadX: 30,
            spreadZ: 26,
            thickness: 6.5,
            tilt: 24,
            frequency: 2.5,
            turbulence: 1.25,
            coverage: 0.55,
            softness: 0.65,
            blending: 'additive'
        }],
        ['amber-core', {
            label: 'Bernstein-Sternenwiege',
            coreColor: '#ffbe66',
            edgeColor: '#7a2c12',
            opacity: 0.58,
            layers: 10,
            spreadX: 22,
            spreadZ: 19,
            thickness: 5.5,
            tilt: 30,
            frequency: 2.9,
            turbulence: 1.4,
            coverage: 0.50,
            softness: 0.60,
            blending: 'additive'
        }],
        ['violet-veil', {
            label: 'Kosmischer Violett-Schleier',
            coreColor: '#c084ff',
            edgeColor: '#2d1457',
            opacity: 0.45,
            layers: 10,
            spreadX: 32,
            spreadZ: 28,
            thickness: 7.5,
            tilt: 22,
            frequency: 2.2,
            turbulence: 1.1,
            coverage: 0.56,
            softness: 0.70,
            blending: 'additive'
        }],
        ['dark-dust', {
            label: 'Dunkle kosmische Staubwolke',
            coreColor: '#050810',
            edgeColor: '#161f33',
            opacity: 0.72,
            layers: 9,
            spreadX: 24,
            spreadZ: 20,
            thickness: 4.5,
            tilt: 18,
            frequency: 3.1,
            turbulence: 1.35,
            coverage: 0.52,
            softness: 0.55,
            blending: 'normal'
        }]
    ]);

    /** @type {WeakMap<MeshBasicNodeMaterial, object>} */
    static materialUniforms = new WeakMap();

    /**
     * Deterministic Mulberry32 PRNG for repeatable 3D cloud layer layouts.
     * @param {number} seed Integer seed.
     * @returns {() => number}
     */
    static createRng(seed) {
        let a = (Math.floor(Number(seed) || 1) >>> 0) || 1;
        return () => {
            a |= 0;
            a = (a + 0x6d2b79f5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /**
     * Clamps and normalizes a partial cloud configuration object against defaults.
     * @param {object | null | undefined} input Partial nebula cloud configuration.
     * @returns {typeof NebulaCloud.DEFAULT_CONFIG}
     */
    static normalizeConfig(input) {
        const d = NebulaCloud.DEFAULT_CONFIG;
        const src = input && typeof input === 'object' ? input : {};
        return {
            coreColor: typeof src.coreColor === 'string' && /^#[0-9a-f]{6}$/i.test(src.coreColor) ? src.coreColor : d.coreColor,
            edgeColor: typeof src.edgeColor === 'string' && /^#[0-9a-f]{6}$/i.test(src.edgeColor) ? src.edgeColor : d.edgeColor,
            opacity: MathUtils.clamp(Number.isFinite(src.opacity) ? src.opacity : d.opacity, 0.02, 2.0),
            layers: Math.round(MathUtils.clamp(Number.isFinite(src.layers) ? src.layers : d.layers, 3, 28)),
            spreadX: MathUtils.clamp(Number.isFinite(src.spreadX) ? src.spreadX : d.spreadX, 2, 200),
            spreadZ: MathUtils.clamp(Number.isFinite(src.spreadZ) ? src.spreadZ : d.spreadZ, 2, 200),
            thickness: MathUtils.clamp(Number.isFinite(src.thickness) ? src.thickness : d.thickness, 0.2, 40),
            tilt: MathUtils.clamp(Number.isFinite(src.tilt) ? src.tilt : d.tilt, 0, 85),
            frequency: MathUtils.clamp(Number.isFinite(src.frequency) ? src.frequency : d.frequency, 0.8, 8.0),
            turbulence: MathUtils.clamp(Number.isFinite(src.turbulence) ? src.turbulence : d.turbulence, 0, 2.8),
            coverage: MathUtils.clamp(Number.isFinite(src.coverage) ? src.coverage : d.coverage, 0.1, 0.95),
            softness: MathUtils.clamp(Number.isFinite(src.softness) ? src.softness : d.softness, 0.15, 1.0),
            blending: src.blending === 'normal' ? 'normal' : 'additive',
            seed: Math.round(MathUtils.clamp(Number.isFinite(src.seed) ? src.seed : d.seed, 1, 99999))
        };
    }

    /**
     * Validates an optional serialized `nebulaCloud` payload from project JSON.
     * @param {unknown} config Candidate config.
     * @returns {boolean}
     */
    static isValidConfig(config) {
        if (config === undefined || config === null) {
            return true;
        }
        return typeof config === 'object' && !Array.isArray(config);
    }

    /**
     * Builds a single batched BufferGeometry containing `layers` stacked, organically staggered,
     * and gently tilted 3D cloud quads with per-layer attributes (`aCloudMeta`: seedOffset, layerFrac, alphaWeight).
     * @param {typeof NebulaCloud.DEFAULT_CONFIG} config Normalized cloud settings.
     * @returns {BufferGeometry}
     */
    static buildStackedCloudGeometry(config) {
        const rand = NebulaCloud.createRng(config.seed);
        const count = config.layers;
        const positions = new Float32Array(count * 4 * 3);
        const uvs = new Float32Array(count * 4 * 2);
        const cloudMeta = new Float32Array(count * 4 * 3);
        const indices = new Uint16Array(count * 6);

        const maxTiltRad = MathUtils.degToRad(config.tilt);
        const corners = [
            [-0.5, -0.5, 0, 0],
            [0.5, -0.5, 1, 0],
            [0.5, 0.5, 1, 1],
            [-0.5, 0.5, 0, 1]
        ];

        for (let i = 0; i < count; i++) {
            const frac = count === 1 ? 0.5 : i / (count - 1);
            // Center-weighted puff envelope: middle layers are wider, top/bottom taper softly
            const verticalProfile = Math.sin(frac * Math.PI * 0.85 + Math.PI * 0.075);
            const sliceScale = 0.68 + verticalProfile * 0.36 + (rand() - 0.5) * 0.22;
            const halfW = config.spreadX * 0.5 * sliceScale;
            const halfD = config.spreadZ * 0.5 * sliceScale;

            const offsetX = (rand() - 0.5) * config.spreadX * 0.32;
            const offsetY = (frac - 0.5) * config.thickness + (rand() - 0.5) * (config.thickness / count) * 0.65;
            const offsetZ = (rand() - 0.5) * config.spreadZ * 0.32;

            const yaw = rand() * Math.PI * 2;
            const pitch = (rand() - 0.5) * 2 * maxTiltRad;
            const roll = (rand() - 0.5) * 2 * maxTiltRad;

            const cy = Math.cos(yaw);
            const sy = Math.sin(yaw);
            const cp = Math.cos(pitch);
            const sp = Math.sin(pitch);
            const cr = Math.cos(roll);
            const sr = Math.sin(roll);

            const layerSeed = (config.seed % 997) * 0.17 + i * 7.31 + rand() * 5.0;
            const alphaWeight = 0.55 + verticalProfile * 0.45;
            const vBase = i * 4;

            for (let c = 0; c < 4; c++) {
                const lx = corners[c][0] * halfW * 2;
                const lz = corners[c][1] * halfD * 2;

                // Rotate horizontal quad by roll (Z), pitch (X), yaw (Y)
                const x1 = lx * cr;
                const y1 = lx * sr;
                const z1 = lz;

                const y2 = y1 * cp - z1 * sp;
                const z2 = y1 * sp + z1 * cp;
                const x2 = x1;

                const wx = x2 * cy - z2 * sy + offsetX;
                const wy = y2 + offsetY;
                const wz = x2 * sy + z2 * cy + offsetZ;

                const vIdx = vBase + c;
                positions[vIdx * 3] = wx;
                positions[vIdx * 3 + 1] = wy;
                positions[vIdx * 3 + 2] = wz;

                uvs[vIdx * 2] = corners[c][2];
                uvs[vIdx * 2 + 1] = corners[c][3];

                cloudMeta[vIdx * 3] = layerSeed;
                cloudMeta[vIdx * 3 + 1] = frac;
                cloudMeta[vIdx * 3 + 2] = alphaWeight;
            }

            const iBase = i * 6;
            indices[iBase] = vBase;
            indices[iBase + 1] = vBase + 1;
            indices[iBase + 2] = vBase + 2;
            indices[iBase + 3] = vBase;
            indices[iBase + 4] = vBase + 2;
            indices[iBase + 5] = vBase + 3;
        }

        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
        geometry.setAttribute('aCloudMeta', new BufferAttribute(cloudMeta, 3));
        geometry.setIndex(new BufferAttribute(indices, 1));
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        return geometry;
    }

    /**
     * Creates a live GPU TSL volumetric cloud slice material with domain-warped organic wisps,
     * seamless radial edge falloff, and live Inspector uniforms.
     * @param {typeof NebulaCloud.DEFAULT_CONFIG} config Normalized cloud settings.
     * @returns {MeshBasicNodeMaterial}
     */
    static createCloudMaterial(config) {
        const uCoreColor = uniform(new Color(config.coreColor));
        const uEdgeColor = uniform(new Color(config.edgeColor));
        const uOpacity = uniform(config.opacity);
        const uFrequency = uniform(config.frequency);
        const uTurbulence = uniform(config.turbulence);
        const uCoverage = uniform(config.coverage);
        const uSoftness = uniform(config.softness);
        const uLayerCount = uniform(Math.max(1, config.layers));

        const hash2 = Fn(([p]) => {
            return fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453123));
        });

        const noise2 = Fn(([p]) => {
            const i = floor(p);
            const f = fract(p);
            const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
            const a = hash2(i);
            const b = hash2(i.add(vec2(1.0, 0.0)));
            const c = hash2(i.add(vec2(0.0, 1.0)));
            const d = hash2(i.add(vec2(1.0, 1.0)));
            return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        });

        const fbm5 = Fn(([p]) => {
            const v0 = noise2(p).mul(0.46);
            const v1 = noise2(p.mul(2.07).add(vec2(13.1, 7.7))).mul(0.25);
            const v2 = noise2(p.mul(4.19).add(vec2(27.4, 19.2))).mul(0.14);
            const v3 = noise2(p.mul(8.37).add(vec2(5.9, 31.6))).mul(0.085);
            const v4 = noise2(p.mul(16.71).add(vec2(41.2, 11.4))).mul(0.045);
            return v0.add(v1).add(v2).add(v3).add(v4);
        });

        const material = new MeshBasicNodeMaterial({
            name: '3D-Nebelwolke',
            transparent: true,
            depthWrite: false,
            side: DoubleSide,
            fog: false,
            blending: config.blending === 'normal' ? NormalBlending : AdditiveBlending
        });

        const aCloudMeta = attribute('aCloudMeta', 'vec3');
        const vCloudMeta = aCloudMeta.toVarying('vCloudMeta');

        const cloudSample = Fn(() => {
            const coord = uv();
            const centered = coord.sub(0.5).mul(2.0);
            const radialDist = length(centered);

            // Domain-warped 5-octave organic cloud wisps with per-slice seed offset
            const seedShift = vec2(vCloudMeta.x, vCloudMeta.x.mul(1.73));
            const p = centered.mul(uFrequency).add(seedShift);

            const qx = fbm5(p);
            const qy = fbm5(p.add(vec2(5.2, 1.3)));
            const warp = vec2(qx, qy).sub(0.5).mul(uTurbulence);

            const mainNoise = fbm5(p.add(warp));
            const fineWisp = fbm5(p.mul(2.25).add(warp.mul(1.45)).add(vec2(3.7, 9.1)));
            const ridge = float(1.0).sub(abs(fineWisp.sub(0.5).mul(2.0)));

            // Organic outer silhouette + strict circular outer guard so square quad borders are 100% invisible
            const distortedRadius = radialDist.add(mainNoise.sub(0.5).mul(0.42));
            const innerBound = clamp(float(1.0).sub(uSoftness), 0.04, 0.82);
            const organicFade = smoothstep(0.96, innerBound, distortedRadius);
            const hardCircleGuard = smoothstep(0.98, 0.56, radialDist);
            const edgeFade = organicFade.mul(hardCircleGuard);

            // Dissolve slices smoothly when viewed nearly edge-on to avoid thin card silhouettes
            const viewFacing = abs(dot(normalView, positionViewDirection));
            const angleFade = smoothstep(0.05, 0.36, viewFacing);

            // Cloud density sculpted by coverage, billowing puffs, and crisp wispy tendrils
            const densityRaw = mainNoise.mul(0.64).add(pow(clamp(ridge, 0.0, 1.0), 1.9).mul(0.46));
            const threshold = float(1.06).sub(uCoverage);
            const cloudBody = smoothstep(threshold.sub(0.28), threshold.add(0.25), densityRaw);

            // Per-layer alpha normalization so stacking 10-28 layers stays velvety and volumetric
            const layerNorm = float(3.9).div(uLayerCount.add(2.6));
            const alpha = clamp(
                cloudBody.mul(edgeFade).mul(angleFade).mul(vCloudMeta.z).mul(uOpacity).mul(layerNorm),
                0.0,
                1.0
            );

            // Luminous core-to-edge gradient with filament highlights and vertical depth tinting
            const filamentBoost = pow(clamp(ridge, 0.0, 1.0), 2.4).mul(0.32);
            const coreMix = clamp(
                pow(cloudBody, 1.35).mul(edgeFade).add(filamentBoost).add(vCloudMeta.y.sub(0.5).mul(0.22)),
                0.0,
                1.0
            );
            const cloudRgb = mix(uEdgeColor, uCoreColor, coreMix);
            return vec4(cloudRgb, alpha);
        })();

        material.colorNode = cloudSample.rgb;
        material.opacityNode = cloudSample.a;

        NebulaCloud.materialUniforms.set(material, {
            uCoreColor,
            uEdgeColor,
            uOpacity,
            uFrequency,
            uTurbulence,
            uCoverage,
            uSoftness,
            uLayerCount
        });
        return material;
    }

    /**
     * Builds a placeable 3D NebulaCloud prototype Group for the Asset Catalog and SceneModelStore.
     * @param {object} [overrides] Optional initial configuration overrides.
     * @returns {Group}
     */
    createCloudGroup(overrides = {}) {
        const config = NebulaCloud.normalizeConfig(overrides);
        const geometry = NebulaCloud.buildStackedCloudGeometry(config);
        const material = NebulaCloud.createCloudMaterial(config);

        const mesh = new Mesh(geometry, material);
        mesh.name = 'Wolken-Schichten';
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.renderOrder = 4;
        mesh.userData.isNebulaCloudMesh = true;

        const group = new Group();
        group.name = '3D-Nebelwolke';
        group.userData.defaultNebulaCloud = config;
        group.add(mesh);
        return group;
    }

    /**
     * Resolves the normalized cloud config stored on a placed NebulaCloud root object (initializing if absent).
     * @param {import('three').Object3D} root Placed model root node.
     * @returns {typeof NebulaCloud.DEFAULT_CONFIG}
     */
    static getOrInitConfig(root) {
        if (!root.userData.nebulaCloud) {
            const defaults = root.userData.defaultNebulaCloud ?? NebulaCloud.DEFAULT_CONFIG;
            root.userData.nebulaCloud = NebulaCloud.normalizeConfig(defaults);
        } else {
            root.userData.nebulaCloud = NebulaCloud.normalizeConfig(root.userData.nebulaCloud);
        }
        return root.userData.nebulaCloud;
    }

    /**
     * Finds the internal volumetric cloud mesh inside a placed NebulaCloud prop.
     * @param {import('three').Object3D | null | undefined} root Placed model root or subtree.
     * @returns {Mesh | null}
     */
    static findCloudMesh(root) {
        if (!root) {
            return null;
        }
        let found = null;
        root.traverse((node) => {
            if (!found && node.isMesh && node.userData?.isNebulaCloudMesh) {
                found = node;
            }
        });
        return found;
    }

    /**
     * Synchronizes a single placed NebulaCloud object's shader uniforms and optionally rebuilds its
     * stacked 3D slice geometry (copy-on-write so sibling cloud instances stay 100% independent).
     * @param {import('three').Object3D} root Placed cloud root object.
     * @param {WeakSet<object> | null} [shared=null] Shared resource registry.
     * @param {{rebuildGeometry?: boolean}} [options] Whether geometric parameters (layers/spread/thickness/tilt/seed) changed.
     */
    static applyConfigToObject(root, shared = null, {rebuildGeometry = false} = {}) {
        const mesh = NebulaCloud.findCloudMesh(root);
        if (!mesh) {
            return;
        }
        const config = NebulaCloud.getOrInitConfig(root);

        // Ensure independent material instance per placed cloud so uniforms & blending never bleed across layers.
        if (!mesh.material || shared?.has(mesh.material) || mesh.material.userData?.cloudOwner !== root) {
            const oldMat = mesh.material;
            const freshMat = NebulaCloud.createCloudMaterial(config);
            freshMat.userData.cloudOwner = root;
            mesh.material = freshMat;
            if (oldMat && !shared?.has(oldMat)) {
                oldMat.dispose();
            }
        }

        const uniforms = NebulaCloud.materialUniforms.get(mesh.material);
        if (uniforms) {
            uniforms.uCoreColor.value.set(config.coreColor);
            uniforms.uEdgeColor.value.set(config.edgeColor);
            uniforms.uOpacity.value = config.opacity;
            uniforms.uFrequency.value = config.frequency;
            uniforms.uTurbulence.value = config.turbulence;
            uniforms.uCoverage.value = config.coverage;
            uniforms.uSoftness.value = config.softness;
            uniforms.uLayerCount.value = Math.max(1, config.layers);
        }

        const targetBlending = config.blending === 'normal' ? NormalBlending : AdditiveBlending;
        if (mesh.material.blending !== targetBlending) {
            mesh.material.blending = targetBlending;
            mesh.material.needsUpdate = true;
        }
        mesh.renderOrder = config.blending === 'normal' ? 6 : 4;

        const geoSig = `${config.layers}|${config.spreadX}|${config.spreadZ}|${config.thickness}|${config.tilt}|${config.seed}`;
        if (rebuildGeometry || mesh.geometry?.userData?.cloudGeoSig !== geoSig) {
            const oldGeo = mesh.geometry;
            const nextGeo = NebulaCloud.buildStackedCloudGeometry(config);
            nextGeo.userData.cloudGeoSig = geoSig;
            mesh.geometry = nextGeo;
            if (oldGeo && !shared?.has(oldGeo)) {
                oldGeo.dispose();
            }
        }
    }

    /**
     * Synchronizes every placed NebulaCloud prop inside a scene subtree (used after project/scene load or undo).
     * @param {import('three').Object3D | null | undefined} root Props group or scene root.
     * @param {WeakSet<object> | null} [shared=null] Shared resources registry.
     */
    static syncObjectTree(root, shared = null) {
        if (!root) {
            return;
        }
        for (const child of root.children ?? []) {
            if (child.userData?.projectAsset === 'nebula-cloud' || child.userData?.nebulaCloud || NebulaCloud.findCloudMesh(child)) {
                NebulaCloud.applyConfigToObject(child, shared, {rebuildGeometry: false});
            }
        }
    }

}
