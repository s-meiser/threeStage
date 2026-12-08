import {
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    Group,
    MathUtils,
    Matrix4,
    Mesh,
    MeshStandardMaterial,
    Vector2,
    Vector3
} from 'three';
import {Random} from '../../Templates/Waldweg/Terrain/Random.js';
import {GrassBladeAtlas} from './GrassBladeAtlas.js';

/**
 * Procedural botanical 3D grass generator producing placeable 16-variant grass carpet patches
 * and single detailed blades with paired Albedo/Normal textures and WindSystem GPU integration.
 */
export class MeadowGrass {
    /**
     * Weighted distribution across all 16 botanical blade variants:
     * 0-3 classic meadow, 4-6 heavy arching, 7-9 twisted S-curve,
     * 10-11 broad woodland sedge, 12-13 tall slender stalks, 14-15 dry/kinked straw.
     */
    static VARIANT_WEIGHTS = [
        0.10, 0.10, 0.08, 0.08,
        0.07, 0.07, 0.06,
        0.05, 0.05, 0.04,
        0.04, 0.04,
        0.04, 0.04,
        0.07, 0.07
    ];

    /** Base 4-segment tapered, V-cupped blade template (9 vertices, 7 triangles). */
    static BLADE_LEVELS = [
        {y: 0.00, halfW: 0.50, cup: 0.00},
        {y: 0.26, halfW: 0.46, cup: 0.03},
        {y: 0.54, halfW: 0.36, cup: 0.05},
        {y: 0.79, halfW: 0.20, cup: 0.04},
        {y: 1.00, halfW: 0.00, cup: 0.02}
    ];

    static BLADE_INDICES = [
        0, 1, 2,
        1, 3, 2,
        2, 3, 4,
        3, 5, 4,
        4, 5, 6,
        5, 7, 6,
        6, 7, 8
    ];

    constructor() {
        this.random = new Random();
        this.atlasGenerator = new GrassBladeAtlas();
        this.cumulativeWeights = this.buildCumulativeWeights(MeadowGrass.VARIANT_WEIGHTS);
    }

    /**
     * Precomputes normalized cumulative probability thresholds for weighted variant picking.
     * @param {number[]} weights Per-variant relative weights.
     * @returns {number[]}
     */
    buildCumulativeWeights(weights) {
        const total = weights.reduce((sum, w) => sum + w, 0);
        let acc = 0;
        return weights.map((w) => {
            acc += w / total;
            return acc;
        });
    }

    /**
     * Samples one of the 16 blade variant indices using the weighted botanical distribution.
     * @param {number} sample Uniform random number in [0, 1).
     * @returns {number}
     */
    pickVariant(sample) {
        for (let i = 0; i < this.cumulativeWeights.length; i++) {
            if (sample <= this.cumulativeWeights[i]) {
                return i;
            }
        }
        return this.cumulativeWeights.length - 1;
    }

    /**
     * Computes variant-specific geometric proportions and bending parameters for one of the 16 blade types.
     * @param {number} variant Variant index 0..15.
     * @param {() => number} nextRandom Seeded random generator.
     * @returns {{heightMult: number, widthMult: number, lean: number, twist: number, sCurve: number, kinkPos: number, flex: number}}
     */
    sampleVariantShape(variant, nextRandom) {
        const {lerp} = MathUtils;
        if (variant <= 3) {
            return {
                heightMult: lerp(0.82, 1.18, nextRandom()),
                widthMult: lerp(0.78, 1.12, nextRandom()),
                lean: lerp(0.22, 0.48, nextRandom()),
                twist: lerp(-0.35, 0.35, nextRandom()),
                sCurve: lerp(-0.08, 0.08, nextRandom()),
                kinkPos: 0,
                flex: 1.0
            };
        }
        if (variant <= 6) {
            return {
                heightMult: lerp(0.95, 1.32, nextRandom()),
                widthMult: lerp(0.85, 1.18, nextRandom()),
                lean: lerp(0.62, 1.08, nextRandom()),
                twist: lerp(-0.45, 0.45, nextRandom()),
                sCurve: lerp(-0.14, 0.14, nextRandom()),
                kinkPos: 0,
                flex: 1.08
            };
        }
        if (variant <= 9) {
            const sign = nextRandom() < 0.5 ? -1 : 1;
            return {
                heightMult: lerp(0.88, 1.24, nextRandom()),
                widthMult: lerp(0.82, 1.15, nextRandom()),
                lean: lerp(0.32, 0.65, nextRandom()),
                twist: sign * lerp(0.65, 1.35, nextRandom()),
                sCurve: sign * lerp(0.16, 0.32, nextRandom()),
                kinkPos: 0,
                flex: 1.04
            };
        }
        if (variant <= 11) {
            return {
                heightMult: lerp(0.54, 0.80, nextRandom()),
                widthMult: lerp(1.45, 1.95, nextRandom()),
                lean: lerp(0.42, 0.78, nextRandom()),
                twist: lerp(-0.25, 0.25, nextRandom()),
                sCurve: lerp(-0.06, 0.06, nextRandom()),
                kinkPos: 0,
                flex: 0.72
            };
        }
        if (variant <= 13) {
            return {
                heightMult: lerp(1.32, 1.82, nextRandom()),
                widthMult: lerp(0.55, 0.78, nextRandom()),
                lean: lerp(0.14, 0.36, nextRandom()),
                twist: lerp(-0.40, 0.40, nextRandom()),
                sCurve: lerp(-0.10, 0.10, nextRandom()),
                kinkPos: 0,
                flex: 1.24
            };
        }
        return {
            heightMult: lerp(0.78, 1.28, nextRandom()),
            widthMult: lerp(0.68, 1.05, nextRandom()),
            lean: lerp(0.45, 0.92, nextRandom()),
            twist: lerp(-0.60, 0.60, nextRandom()),
            sCurve: lerp(-0.18, 0.18, nextRandom()),
            kinkPos: lerp(0.34, 0.66, nextRandom()),
            flex: 0.92
        };
    }

    /**
     * Builds a placeable, self-contained circular ~3.6 m 3D grass carpet Group made of clumped
     * 16-variant botanical blades baked into a single standard BufferGeometry for exact raycasting,
     * tight bounding boxes, cloning, and WindSystem animation.
     * @param {import('../../World/WindSystem.js').WindSystem | null} [windSystem=null] Active scene wind engine.
     * @param {object} [options] Patch layout options.
     * @param {number} [options.count=1800] Number of blades in the carpet patch.
     * @param {number} [options.radius=1.8] Outer radius of the circular carpet in meters.
     * @param {number} [options.seed=4217] Deterministic PRNG seed.
     * @returns {Group}
     */
    createPatchGroup(windSystem = null, {count = 1800, radius = 1.8, seed = 4217} = {}) {
        const {lerp, clamp} = MathUtils;
        const nextRandom = this.random.createGenerator(seed);
        const blades = [];
        let written = 0;

        while (written < count) {
            const radial = Math.sqrt(nextRandom()) * radius;
            const theta = nextRandom() * Math.PI * 2;
            const cx = Math.cos(theta) * radial;
            const cz = Math.sin(theta) * radial;
            const edgeFade = clamp((radius - radial) / (radius * 0.28), 0.35, 1.0);

            const tuftBlades = Math.min(count - written, 5 + Math.floor(nextRandom() * 5));
            const tuftRadius = lerp(0.03, 0.14, nextRandom());
            const macroPatch = 0.5 + 0.5 * Math.sin(cx * 1.3 + cz * 1.1) * Math.cos(cx * 0.9 - cz * 1.4);
            const tuftBaseHeight = lerp(0.26, 0.50, nextRandom() ** 0.85) * edgeFade;
            const tuftBaseWidth = lerp(0.022, 0.038, nextRandom());
            const tuftTint = clamp(macroPatch * 0.6 + nextRandom() * 0.35, 0, 1);
            const baseFan = nextRandom() * Math.PI * 2;

            for (let b = 0; b < tuftBlades; b++) {
                const fanAngle = baseFan + (b / tuftBlades) * Math.PI * 2 + (nextRandom() - 0.5) * 0.85;
                const r = tuftRadius * Math.sqrt(nextRandom());
                const x = cx + Math.cos(fanAngle) * r;
                const z = cz + Math.sin(fanAngle) * r;
                if (Math.hypot(x, z) > radius * 1.04) {
                    continue;
                }
                const variant = this.pickVariant(nextRandom());
                const shape = this.sampleVariantShape(variant, nextRandom);
                blades.push({
                    x,
                    z,
                    yaw: fanAngle + (nextRandom() - 0.5) * 0.75,
                    height: tuftBaseHeight * shape.heightMult * lerp(0.85, 1.15, nextRandom()),
                    width: tuftBaseWidth * shape.widthMult,
                    lean: shape.lean,
                    twist: shape.twist,
                    sCurve: shape.sCurve,
                    kinkPos: shape.kinkPos,
                    variant,
                    tint: clamp(tuftTint + (nextRandom() - 0.5) * 0.18, 0, 1),
                    flex: shape.flex
                });
                written++;
            }
        }

        const geometry = this.buildMergedBladeGeometry(blades);
        const material = this.createWindMaterial(windSystem, 1.0);
        const mesh = new Mesh(geometry, material);
        mesh.name = 'Gras-Teppich';
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.userData.conformToTerrain = true;

        const group = new Group();
        group.name = 'Gras-Teppich (Prozedural)';
        group.userData.defaultWind = {receive: true, strength: 1};
        group.add(mesh);
        return group;
    }

    /**
     * Builds a single detailed, arched botanical 3D grass blade Group for close inspection or precise placement.
     * @param {import('../../World/WindSystem.js').WindSystem | null} [windSystem=null] Active scene wind engine.
     * @param {object} [options] Single blade parameters.
     * @param {number} [options.variant=1] Botanical atlas column 0..15.
     * @returns {Group}
     */
    createBladeGroup(windSystem = null, {variant = 1} = {}) {
        const geometry = this.buildMergedBladeGeometry([{
            x: 0,
            z: 0,
            yaw: 0,
            height: 0.45,
            width: 0.042,
            lean: 0.36,
            twist: 0.24,
            sCurve: 0.06,
            kinkPos: 0,
            variant,
            tint: 0.48,
            flex: 1.0
        }]);
        const material = this.createWindMaterial(windSystem, 1.0);
        const mesh = new Mesh(geometry, material);
        mesh.name = 'Grashalm';
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        const group = new Group();
        group.name = 'Grashalm (Prozedural)';
        group.userData.defaultWind = {receive: true, strength: 1};
        group.add(mesh);
        return group;
    }

    /**
     * Bakes an array of blade descriptors into one standard BufferGeometry with exact vertex positions,
     * smooth upward-biased normals, 16-column atlas UVs, and per-vertex wind attributes (aGrassWind).
     * @param {Array<object>} blades Blade descriptors.
     * @returns {BufferGeometry}
     */
    buildMergedBladeGeometry(blades) {
        const vertsPerBlade = 9;
        const trisPerBlade = 7;
        const totalVerts = blades.length * vertsPerBlade;
        const totalIndices = blades.length * trisPerBlade * 3;

        const positions = new Float32Array(totalVerts * 3);
        const normals = new Float32Array(totalVerts * 3);
        const uvs = new Float32Array(totalVerts * 2);
        const baseY = new Float32Array(totalVerts);
        const bladeRoots = new Float32Array(blades.length * 2);
        // aGrassWind: x = heightFrac (0..1), y = bladeHeight, z = flex, w = tint (0..1)
        const grassWind = new Float32Array(totalVerts * 4);
        const indices = totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

        const colSpan = 1 / GrassBladeAtlas.VARIANT_COUNT;
        const levels = MeadowGrass.BLADE_LEVELS;

        for (let i = 0; i < blades.length; i++) {
            const b = blades[i];
            bladeRoots[i * 2] = b.x;
            bladeRoots[i * 2 + 1] = b.z;
            const cosY = Math.cos(b.yaw);
            const sinY = Math.sin(b.yaw);
            const isBroad = b.variant >= 10 && b.variant <= 11 ? 1 : 0;
            const vBase = i * vertsPerBlade;

            const writeVertex = (localIdx, sideX, hFrac, cupZ, uLocal) => {
                const belly = 1 + isBroad * Math.sin(hFrac * Math.PI) * 0.28;
                const twistAngle = b.twist * hFrac;
                const cosT = Math.cos(twistAngle);
                const sinT = Math.sin(twistAngle);

                const rawX = sideX * b.width * belly;
                const rawZ = cupZ * b.width;
                const twistedX = rawX * cosT - rawZ * sinT;
                const twistedZ = rawX * sinT + rawZ * cosT;

                const arch = b.lean * hFrac * hFrac * b.height;
                const sBend = b.sCurve * Math.sin(hFrac * Math.PI) * b.height * hFrac;
                const kinkAmount = b.kinkPos > 0.01 ? Math.max(0, hFrac - b.kinkPos) : 0;
                const kinkForward = kinkAmount * b.height * 0.72;
                const kinkDrop = kinkAmount * b.height * 0.42;

                const lx = twistedX + sBend;
                const ly = Math.max(0, hFrac * b.height - arch * 0.26 - kinkDrop);
                const lz = twistedZ + arch + kinkForward;

                const px = b.x + lx * cosY - lz * sinY;
                const py = ly;
                const pz = b.z + lx * sinY + lz * cosY;

                const vIndex = vBase + localIdx;
                positions[vIndex * 3] = px;
                positions[vIndex * 3 + 1] = py;
                positions[vIndex * 3 + 2] = pz;
                baseY[vIndex] = py;

                // Soft dome-up blended normal for smooth sunlit grass shading
                const nxLocal = sideX * 0.48;
                const nyLocal = 0.92;
                const nzLocal = 0.28;
                const rnx = nxLocal * cosY - nzLocal * sinY;
                const rnz = nxLocal * sinY + nzLocal * cosY;
                const nLen = Math.hypot(rnx * 0.42, nyLocal * 0.42 + 0.58, rnz * 0.42) || 1;
                normals[vIndex * 3] = (rnx * 0.42) / nLen;
                normals[vIndex * 3 + 1] = (nyLocal * 0.42 + 0.58) / nLen;
                normals[vIndex * 3 + 2] = (rnz * 0.42) / nLen;

                const clampedU = MathUtils.clamp(uLocal, 0.05, 0.95);
                uvs[vIndex * 2] = (b.variant + clampedU) * colSpan;
                uvs[vIndex * 2 + 1] = hFrac;

                grassWind[vIndex * 4] = hFrac;
                grassWind[vIndex * 4 + 1] = b.height;
                grassWind[vIndex * 4 + 2] = b.flex;
                grassWind[vIndex * 4 + 3] = b.tint;
            };

            writeVertex(0, -levels[0].halfW, levels[0].y, levels[0].cup, 0.0);
            writeVertex(1, levels[0].halfW, levels[0].y, levels[0].cup, 1.0);
            writeVertex(2, -levels[1].halfW, levels[1].y, levels[1].cup, 0.0);
            writeVertex(3, levels[1].halfW, levels[1].y, levels[1].cup, 1.0);
            writeVertex(4, -levels[2].halfW, levels[2].y, levels[2].cup, 0.0);
            writeVertex(5, levels[2].halfW, levels[2].y, levels[2].cup, 1.0);
            writeVertex(6, -levels[3].halfW, levels[3].y, levels[3].cup, 0.0);
            writeVertex(7, levels[3].halfW, levels[3].y, levels[3].cup, 1.0);
            writeVertex(8, 0.0, levels[4].y, levels[4].cup, 0.5);

            const iBase = i * MeadowGrass.BLADE_INDICES.length;
            for (let k = 0; k < MeadowGrass.BLADE_INDICES.length; k++) {
                indices[iBase + k] = vBase + MeadowGrass.BLADE_INDICES[k];
            }
        }

        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new BufferAttribute(normals, 3));
        geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
        geometry.setAttribute('aGrassWind', new BufferAttribute(grassWind, 4));
        geometry.setIndex(new BufferAttribute(indices, 1));
        geometry.userData.bladeRoots = bladeRoots;
        geometry.userData.baseY = baseY;
        geometry.userData.vertsPerBlade = vertsPerBlade;
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        return geometry;
    }

    /**
     * Conforms every terrain-conforming procedural grass patch inside a scene subtree to the live
     * terrain surface by snapping each individual blade root onto the terrain heightfield.
     * @param {import('three').Object3D | null} root Root node or specific placed grass model.
     * @param {Mesh | null} terrain Live terrain mesh.
     * @param {WeakSet<object> | null} [shared=null] Shared resource set for copy-on-write geometry cloning.
     */
    static conformObjectToTerrain(root, terrain, shared = null) {
        if (!root || !terrain?.geometry?.attributes?.position) {
            return;
        }

        const targets = [];
        root.traverse((node) => {
            if (node.isMesh && node.userData?.conformToTerrain && node.geometry?.userData?.bladeRoots) {
                targets.push(node);
            }
        });
        if (targets.length === 0) {
            return;
        }

        terrain.updateWorldMatrix(true, false);
        const terrainPositions = terrain.geometry.attributes.position;
        const size = terrain.userData.terrainSize ?? {};
        const cols = (size.widthSegments ?? Math.round(Math.sqrt(terrainPositions.count)) - 1) + 1;
        const rows = (size.heightSegments ?? Math.round(terrainPositions.count / cols) - 1) + 1;
        terrain.geometry.computeBoundingBox();
        const {min, max} = terrain.geometry.boundingBox;
        const spanX = Math.max(max.x - min.x, 1e-5);
        const spanZ = Math.max(max.z - min.z, 1e-5);

        const invTerrain = new Matrix4().copy(terrain.matrixWorld).invert();
        const invMesh = new Matrix4();
        const probe = new Vector3();

        const sampleTerrainLocalY = (tx, tz) => {
            const u = MathUtils.clamp((tx - min.x) / spanX, 0, 1) * (cols - 1);
            const v = MathUtils.clamp((tz - min.z) / spanZ, 0, 1) * (rows - 1);
            const c0 = Math.floor(u);
            const r0 = Math.floor(v);
            const c1 = Math.min(c0 + 1, cols - 1);
            const r1 = Math.min(r0 + 1, rows - 1);
            const fx = u - c0;
            const fz = v - r0;
            const y00 = terrainPositions.getY(r0 * cols + c0);
            const y10 = terrainPositions.getY(r0 * cols + c1);
            const y01 = terrainPositions.getY(r1 * cols + c0);
            const y11 = terrainPositions.getY(r1 * cols + c1);
            const y0 = y00 + (y10 - y00) * fx;
            const y1 = y01 + (y11 - y01) * fx;
            return y0 + (y1 - y0) * fz;
        };

        for (const mesh of targets) {
            if (shared?.has(mesh.geometry) || mesh.geometry.userData.conformedOwner !== mesh) {
                const cloned = mesh.geometry.clone();
                cloned.userData = {
                    ...mesh.geometry.userData,
                    bladeRoots: mesh.geometry.userData.bladeRoots,
                    baseY: mesh.geometry.userData.baseY,
                    conformedOwner: mesh
                };
                mesh.geometry = cloned;
            }
            mesh.updateWorldMatrix(true, false);
            invMesh.copy(mesh.matrixWorld).invert();

            const posAttr = mesh.geometry.attributes.position;
            const {bladeRoots, baseY, vertsPerBlade = 9} = mesh.geometry.userData;
            const bladeCount = bladeRoots.length / 2;

            for (let b = 0; b < bladeCount; b++) {
                const rx = bladeRoots[b * 2];
                const rz = bladeRoots[b * 2 + 1];
                // Root position in world -> terrain local -> sample surface height -> world -> mesh local
                probe.set(rx, 0, rz).applyMatrix4(mesh.matrixWorld).applyMatrix4(invTerrain);
                probe.y = sampleTerrainLocalY(probe.x, probe.z) - 0.025;
                probe.applyMatrix4(terrain.matrixWorld).applyMatrix4(invMesh);
                const rootLocalY = probe.y;

                const vStart = b * vertsPerBlade;
                for (let k = 0; k < vertsPerBlade; k++) {
                    const vIdx = vStart + k;
                    posAttr.setY(vIdx, baseY[vIdx] + rootLocalY);
                }
            }

            posAttr.needsUpdate = true;
            mesh.geometry.computeBoundingBox();
            mesh.geometry.computeBoundingSphere();
        }
    }

    /**
     * Creates a botanical PBR MeshStandardMaterial linked to the scene's WindSystem uniforms.
     * @param {import('../../World/WindSystem.js').WindSystem | null} windSystem Scene wind controller.
     * @param {number} [initialObjectFactor=1] Initial per-object wind multiplier.
     * @returns {MeshStandardMaterial}
     */
    createWindMaterial(windSystem, initialObjectFactor = 1) {
        const {map, normalMap} = this.atlasGenerator.createTextures();
        const material = new MeshStandardMaterial({
            name: 'Prozedurales Wiesengras',
            map,
            normalMap,
            normalScale: new Vector2(0.85, 0.85),
            color: 0xffffff,
            roughness: 0.80,
            metalness: 0.0,
            side: DoubleSide
        });

        const factorUniform = {value: initialObjectFactor};
        const bindShader = (targetMaterial, windFactor) => {
            targetMaterial.onBeforeCompile = (shader) => {
                const shared = windSystem?.uniforms;
                shader.uniforms.uWindTime = shared?.uWindTime ?? {value: 0};
                shader.uniforms.uWindStrength = shared?.uWindStrength ?? {value: 0};
                shader.uniforms.uWindSpeed = shared?.uWindSpeed ?? {value: 1.45};
                shader.uniforms.uWindDir = shared?.uWindDir ?? {value: new Vector2(0.9, 0.42)};
                shader.uniforms.uWindTurbulence = shared?.uWindTurbulence ?? {value: 0.55};
                shader.uniforms.uWindOrigin = shared?.uWindOrigin ?? {value: {x: 0, y: 0, z: 0}};
                shader.uniforms.uWindRadius = shared?.uWindRadius ?? {value: 0};
                shader.uniforms.uWindSunDir = shared?.uWindSunDir ?? {value: {x: 0.55, y: 0.65, z: 0.52}};
                shader.uniforms.uObjectWindFactor = windFactor;

                shader.vertexShader = shader.vertexShader
                    .replace(
                        '#include <common>',
                        `#include <common>
                        attribute vec4 aGrassWind;
                        uniform float uWindTime;
                        uniform float uWindStrength;
                        uniform float uWindSpeed;
                        uniform vec2 uWindDir;
                        uniform float uWindTurbulence;
                        uniform vec3 uWindOrigin;
                        uniform float uWindRadius;
                        uniform float uObjectWindFactor;
                        varying float vGrassHeight;
                        varying float vGrassTint;
                        varying float vGrassGust;
                        varying vec3 vGrassWorldPos;`
                    )
                    .replace(
                        '#include <begin_vertex>',
                        `#include <begin_vertex>
                        float hFrac = aGrassWind.x;
                        float bladeH = aGrassWind.y;
                        float bladeFlex = aGrassWind.z;
                        vGrassHeight = hFrac;
                        vGrassTint = aGrassWind.w;

                        vec3 worldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
                        float activeWind = uWindStrength * uObjectWindFactor;
                        float gustWave = 0.0;
                        if (activeWind > 0.0001) {
                            float zoneMask = uWindRadius > 0.001
                                ? smoothstep(uWindRadius, uWindRadius * 0.15, distance(worldPos, uWindOrigin))
                                : 1.0;
                            float primaryPhase = dot(worldPos.xz, uWindDir) * 0.34 - uWindTime * uWindSpeed;
                            vec2 crossDir = vec2(-uWindDir.y, uWindDir.x);
                            gustWave = sin(primaryPhase) * 0.55
                                + sin(primaryPhase * 0.47 + dot(worldPos.xz, crossDir) * 0.21) * 0.45;
                            float flutter = sin(uWindTime * 3.9 + worldPos.x * 4.3 + worldPos.z * 3.7)
                                * 0.16 * uWindTurbulence;
                            float sway = (0.35 + gustWave * (0.45 + 0.35 * uWindTurbulence) + flutter)
                                * activeWind * bladeFlex * zoneMask;

                            float bend = hFrac * hFrac * bladeH * sway;
                            vec3 worldDir = vec3(uWindDir.x, 0.0, uWindDir.y);
                            vec3 localDir = vec3(
                                dot(modelMatrix[0].xyz, worldDir),
                                dot(modelMatrix[1].xyz, worldDir),
                                dot(modelMatrix[2].xyz, worldDir)
                            );
                            float localLen = length(localDir);
                            if (localLen > 0.0001) {
                                transformed += (localDir / localLen) * bend;
                                transformed.y -= abs(bend) * 0.24;
                            }
                            worldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
                        }
                        vGrassGust = clamp(gustWave * 0.5 + 0.5, 0.0, 1.0);
                        vGrassWorldPos = worldPos;`
                    );

                shader.fragmentShader = shader.fragmentShader
                    .replace(
                        '#include <common>',
                        `#include <common>
                        uniform vec3 uWindSunDir;
                        varying float vGrassHeight;
                        varying float vGrassTint;
                        varying float vGrassGust;
                        varying vec3 vGrassWorldPos;`
                    )
                    .replace(
                        '#include <color_fragment>',
                        `#include <color_fragment>
                        vec3 macroTint = mix(vec3(0.84, 0.90, 0.80), vec3(1.12, 1.04, 0.88), vGrassTint);
                        float rootAo = smoothstep(0.0, 0.30, vGrassHeight) * 0.64 + 0.36;
                        float waveSheen = mix(0.95, 1.07, vGrassGust * vGrassHeight);
                        diffuseColor.rgb *= macroTint * rootAo * waveSheen;`
                    )
                    .replace(
                        '#include <emissivemap_fragment>',
                        `#include <emissivemap_fragment>
                        vec3 viewToCam = normalize(cameraPosition - vGrassWorldPos);
                        float backLight = pow(clamp(dot(viewToCam, -normalize(uWindSunDir)), 0.0, 1.0), 3.5);
                        vec3 sssTint = mix(vec3(0.11, 0.17, 0.03), vec3(0.26, 0.21, 0.06), vGrassTint);
                        float tipMask = vGrassHeight * vGrassHeight;
                        totalEmissiveRadiance += sssTint * (0.03 + backLight * 0.32) * tipMask;`
                    );
            };
            targetMaterial.customProgramCacheKey = () => 'threestage-meadow-grass-v3-windsystem';
        };

        material.userData.meadowGrassWindFactor = factorUniform;
        material.userData.bindMeadowGrassShader = bindShader;
        bindShader(material, factorUniform);
        return material;
    }

}
