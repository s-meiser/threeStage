import {BufferGeometry, Float32BufferAttribute, Group, MathUtils, Mesh} from 'three';
import {Random} from '../../Templates/Waldweg/Terrain/Random.js';
import {GrassBladeAtlas} from './GrassBladeAtlas.js';
import {GrassWindMaterial} from './GrassWindMaterial.js';

/**
 * Generates detailed grass patches with folded 3D leaves and optional branching seed heads.
 */
export class HighQualityGrass {
    static PRESETS = {
        meadow: {
            radius: 0.97, tufts: 500, blades: 9, spread: 0.057, variation: 0.40, segments: 6,
            length: [0.12, 0.39], width: [0.0038, 0.0105], bend: [0.95, 2.15], dry: 0.075, heads: 0,
            albedoGain: [1.08, 1.15, 1.08]
        },
        lawn: {
            radius: 0.66, tufts: 1420, blades: 9, spread: 0.026, variation: 0.10, segments: 3,
            length: [0.066, 0.117], width: [0.0028, 0.0058], bend: [0.44, 1.30], dry: 0.010, heads: 0,
            albedoGain: [1.07, 1.24, 1.08]
        },
        wild: {
            radius: 1.10, tufts: 360, blades: 11, spread: 0.077, variation: 0.44, segments: 6,
            length: [0.20, 0.55], width: [0.0040, 0.0120], bend: [1.05, 2.27], dry: 0.19, heads: 0.35,
            albedoGain: [1.10, 1.14, 1.08]
        }
    };

    static GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

    /**
     * Builds a seeded, terrain-conforming grass patch in scene meters.
     * @param {import('../../World/WindSystem.js').WindSystem | null} [windSystem=null] Scene wind.
     * @param {{preset?: 'meadow'|'lawn'|'wild', seed?: number}} [options] Grass type and random seed.
     * @returns {Group}
     */
    createPatchGroup(windSystem = null, {preset = 'meadow', seed = 81427} = {}) {
        if (!Object.hasOwn(HighQualityGrass.PRESETS, preset)) {
            throw new RangeError(`Unbekannter Gras-Typ: ${preset}`);
        }
        const profile = HighQualityGrass.PRESETS[preset];
        const next = new Random().createGenerator(seed);
        const {blades, heads} = this.samplePatch(profile, next);
        const material = new GrassWindMaterial().createMaterial(windSystem);
        material.name = 'Prozedurales HQ-Gras';
        material.normalScale.setScalar(0.42);
        this.tintAlbedo(material.map, profile.albedoGain);

        const group = new Group();
        group.userData.defaultWind = {receive: true, strength: 1};
        const leaves = this.createGeometry(blades, (buffer, blade) => this.appendBlade(buffer, blade, profile.segments));
        group.add(this.createMesh('Grashalme', leaves, material));
        if (heads.length > 0) {
            const stalks = this.createGeometry(heads, (buffer, head) => this.appendSeedHead(buffer, head));
            group.add(this.createMesh('Samenstände', stalks, material));
        }
        return group;
    }

    /**
     * Applies the preset's color to its generated sRGB texture.
     * @param {import('three').CanvasTexture} map Grass albedo atlas.
     * @param {number[]} gain Red, green and blue multipliers in the stored color space.
     */
    tintAlbedo(map, gain) {
        const {width, height} = map.image;
        const context = map.image.getContext('2d');
        const image = context?.getImageData?.(0, 0, width, height);
        if (!image) {
            return;
        }
        const [red, green, blue] = gain;
        for (let i = 0; i < image.data.length; i += 4) {
            image.data[i] *= red;
            image.data[i + 1] *= green;
            image.data[i + 2] *= blue;
        }
        context.putImageData(image, 0, 0);
        map.needsUpdate = true;
    }

    /**
     * Distributes unevenly spaced tufts with correlated height and foliage color.
     * @param {object} profile Grass preset.
     * @param {() => number} next Seeded random source.
     * @returns {{blades: object[], heads: object[]}}
     */
    samplePatch(profile, next) {
        const {lerp, smoothstep} = MathUtils;
        const blades = [];
        const heads = [];
        for (let i = 0; i < profile.tufts; i++) {
            const angle = i * HighQualityGrass.GOLDEN_ANGLE + (next() - 0.5) * 0.65;
            const radius = Math.sqrt((i + next()) / profile.tufts);
            const outline = 0.93 + 0.047 * Math.sin(angle * 3) + 0.038 * Math.cos(angle * 5 + 0.9);
            const x = Math.cos(angle) * radius * outline * profile.radius;
            const z = Math.sin(angle) * radius * outline * profile.radius;
            const growth = 0.5 + 0.5 * Math.sin(x * 7.3 + z * 2.1) * Math.cos(z * 6.7 - x * 2.9);
            const edge = 1 - 0.81 * smoothstep(radius, 0.76, 1);
            const density = lerp(1, 0.42 + growth * 0.58, profile.variation);
            const count = Math.max(1, Math.round(profile.blades * density * edge * lerp(0.78, 1.22, next())));
            const tuftLength = lerp(profile.length[0], profile.length[1], 0.58 * next() + 0.42 * growth);
            const width = lerp(...profile.width, next());
            const tuftColor = Math.floor(next() * 4);
            const fan = next() * Math.PI * 2;

            for (let b = 0; b < count; b++) {
                const azimuth = fan + b * HighQualityGrass.GOLDEN_ANGLE + (next() - 0.5) * 0.85;
                const offset = profile.spread * Math.sqrt(next()) * lerp(0.42, 1, growth);
                const dry = next() < profile.dry * lerp(1.7, 0.45, growth);
                const variant = dry ? 14 + Math.floor(next() * 2) : tuftColor + (next() < 0.24 ? 4 : 0);
                blades.push({
                    x: x + Math.cos(azimuth) * offset,
                    z: z + Math.sin(azimuth) * offset,
                    yaw: azimuth - Math.PI / 2,
                    length: tuftLength * lerp(0.60, 1.23, next()) * lerp(0.70, 1, edge),
                    width: width * lerp(0.67, 1.27, next()),
                    tilt: lerp(0.04, 0.47, next()),
                    bend: lerp(...profile.bend, next()),
                    twist: lerp(-1.1, 1.1, next()),
                    curve: lerp(-0.15, 0.15, next()),
                    variant,
                    flex: lerp(0.58, 1.15, next()),
                    tint: lerp(0.2, 0.8, next())
                });
            }

            if (next() < profile.heads * edge) {
                heads.push({
                    x, z, yaw: fan, length: lerp(0.43, 0.84, next()),
                    lean: lerp(0.055, 0.22, next()), width: lerp(0.0028, 0.0049, next()),
                    variant: 12 + Math.floor(next() * 2), flex: lerp(0.65, 0.86, next()), tint: 0.64
                });
            }
        }
        return {blades, heads};
    }

    /**
     * Builds one indexed mesh per part and records the flat geometry for repeatable terrain fitting.
     * @param {object[]} items Fixed-stride blade or stem descriptors.
     * @param {Function} append Writes the geometry for one descriptor.
     * @returns {BufferGeometry}
     */
    createGeometry(items, append) {
        const buffer = {positions: [], uvs: [], wind: [], indices: []};
        const roots = new Float32Array(items.length * 2);
        for (const [i, item] of items.entries()) {
            roots.set([item.x, item.z], i * 2);
            append(buffer, item);
        }

        const geometry = new BufferGeometry();
        const position = new Float32BufferAttribute(buffer.positions, 3);
        geometry.setAttribute('position', position);
        geometry.setAttribute('uv', new Float32BufferAttribute(buffer.uvs, 2));
        geometry.setAttribute('aGrassWind', new Float32BufferAttribute(buffer.wind, 4));
        geometry.setIndex(buffer.indices);
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();

        const baseY = new Float32Array(position.count);
        for (let i = 0; i < position.count; i++) {
            baseY[i] = position.getY(i);
        }
        geometry.userData = {bladeRoots: roots, baseY, vertsPerBlade: position.count / items.length};
        return geometry;
    }

    /**
     * Appends an arched blade with a raised midrib, twisted edges, and a single pointed tip.
     * @param {object} buffer Geometry buffers.
     * @param {object} blade Blade descriptor.
     * @param {number} segments Number of centerline intervals.
     */
    appendBlade(buffer, blade, segments) {
        const vertex = this.createVertexWriter(buffer, blade);
        const first = buffer.positions.length / 3;
        const {length, width, tilt, bend, twist, curve} = blade;
        for (let row = 0; row <= segments; row++) {
            const t = row / segments;
            const angle = tilt + bend * t;
            const x = length * curve * t * t;
            const y = length * (Math.sin(angle) - Math.sin(tilt)) / bend;
            const z = length * (Math.cos(tilt) - Math.cos(angle)) / bend;
            if (row === segments) {
                const tip = vertex(x, y, z, 0.5, 1);
                buffer.indices.push(tip - 3, tip - 2, tip, tip - 2, tip - 1, tip);
                break;
            }

            const taper = (0.66 + 0.34 * MathUtils.smoothstep(t, 0, 0.25)) * (1 - t ** 1.6);
            const halfWidth = width * taper * 0.5;
            const roll = twist * t;
            const lift = halfWidth * Math.sin(roll);
            const fold = halfWidth * (0.68 - 0.32 * t);
            const right = halfWidth * Math.cos(roll);
            vertex(x - right, y - lift * Math.sin(angle) - fold * Math.sin(angle),
                z + lift * Math.cos(angle) + fold * Math.cos(angle), 0.06, t);
            vertex(x, y, z, 0.5, t);
            vertex(x + right, y + lift * Math.sin(angle) - fold * Math.sin(angle),
                z - lift * Math.cos(angle) + fold * Math.cos(angle), 0.94, t);

            if (row > 0) {
                const i = first + (row - 1) * 3;
                buffer.indices.push(i, i + 1, i + 3, i + 1, i + 4, i + 3,
                    i + 1, i + 2, i + 4, i + 2, i + 5, i + 4);
            }
        }
    }

    /**
     * Appends a tapered stem and spiraling panicle branches with paired 3D spikelets.
     * @param {object} buffer Geometry buffers.
     * @param {object} stem Stem descriptor.
     */
    appendSeedHead(buffer, stem) {
        const {length, width, lean} = stem;
        const vertex = this.createVertexWriter(buffer, stem);
        const first = buffer.positions.length / 3;
        for (let row = 0; row <= 7; row++) {
            const t = row / 7;
            for (let side = 0; side < 3; side++) {
                const angle = side * Math.PI * 2 / 3;
                const radius = width * (0.44 - 0.24 * t);
                vertex(Math.cos(angle) * radius, t * length,
                    lean * t * t + Math.sin(angle) * radius, 0.26 + 0.24 * side, t);
                if (row > 0) {
                    const i = first + (row - 1) * 3 + side;
                    const j = first + (row - 1) * 3 + (side + 1) % 3;
                    buffer.indices.push(i, i + 3, j, j, i + 3, j + 3);
                }
            }
        }

        for (let level = 0; level < 6; level++) {
            const t = 0.76 + level * 0.042;
            const angle = level * HighQualityGrass.GOLDEN_ANGLE;
            const reach = length * (0.062 - level * 0.008);
            const x = Math.cos(angle) * reach;
            const z = Math.sin(angle) * reach;
            const base = [0, t * length, lean * t * t];
            const joint = [x, base[1] + reach * 0.58, base[2] + z];
            this.appendSpikelet(buffer, vertex, base, joint, width * 0.17, length);
            this.appendSpikelet(buffer, vertex, joint,
                [x * 1.17, joint[1] + length * 0.029, base[2] + z * 1.17], width * 0.69, length);
            const inner = [x * 0.66, base[1] + reach * 0.38, base[2] + z * 0.66];
            this.appendSpikelet(buffer, vertex, inner,
                [x * 0.78 - z * 0.20, inner[1] + length * 0.021, base[2] + z * 0.78 + x * 0.20],
                width * 0.58, length);
        }
    }

    /**
     * Appends a pointed four-sided spikelet or the slender branch that supports it.
     * @param {object} buffer Geometry buffers.
     * @param {Function} vertex Stem vertex writer.
     * @param {number[]} base Lower endpoint.
     * @param {number[]} tip Upper endpoint.
     * @param {number} radius Cross-section radius.
     * @param {number} stemLength Length used to maintain continuous wind motion.
     */
    appendSpikelet(buffer, vertex, base, tip, radius, stemLength) {
        const [x, y, z] = base.map((value, i) => MathUtils.lerp(value, tip[i], 0.45));
        const write = (px, py, pz, u) => vertex(px, py, pz, u, Math.min(1, py / stemLength));
        const start = write(...base, 0.5);
        const end = write(...tip, 0.5);
        write(x + radius, y, z, 0.22);
        write(x, y, z + radius, 0.38);
        write(x - radius, y, z, 0.78);
        write(x, y, z - radius, 0.62);
        for (let side = 0; side < 4; side++) {
            const a = start + 2 + side;
            const b = start + 2 + (side + 1) % 4;
            buffer.indices.push(start, a, b, end, b, a);
        }
    }

    /**
     * Returns a vertex writer bound to the root, orientation and atlas stripe of one plant.
     * @param {object} buffer Geometry buffers.
     * @param {object} item Blade or stem descriptor.
     * @returns {Function}
     */
    createVertexWriter(buffer, item) {
        const cos = Math.cos(item.yaw);
        const sin = Math.sin(item.yaw);
        return (x, y, z, u, t) => {
            const index = buffer.positions.length / 3;
            buffer.positions.push(item.x + x * cos - z * sin, y, item.z + x * sin + z * cos);
            buffer.uvs.push((item.variant + u) / GrassBladeAtlas.VARIANT_COUNT, t);
            buffer.wind.push(t, item.length, item.flex, item.tint);
            return index;
        };
    }

    /**
     * Marks a grass mesh for the editor's per-root terrain adjustment.
     * @param {string} name Layer name.
     * @param {BufferGeometry} geometry Baked grass geometry.
     * @param {import('three').Material} material Wind-enabled grass material.
     * @returns {Mesh}
     */
    createMesh(name, geometry, material) {
        const mesh = new Mesh(geometry, material);
        mesh.name = name;
        mesh.receiveShadow = true;
        mesh.userData.conformToTerrain = true;
        return mesh;
    }
}
