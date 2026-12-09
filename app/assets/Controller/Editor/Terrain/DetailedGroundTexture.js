import {CanvasTexture, MathUtils, SRGBColorSpace} from 'three';
import {MeshStandardNodeMaterial} from 'three/webgpu';
import {
    bumpMap,
    clamp,
    dot,
    float,
    floor,
    Fn,
    fract,
    materialColor,
    materialReference,
    materialRoughness,
    mix,
    smoothstep,
    sRGBTransferEOTF,
    texture,
    uniform,
    uv,
    vec2,
    vec3,
    vec4
} from 'three/tsl';
import {GROUND_CENTER_Z, GROUND_TILE_SIZE} from '../Data/Constants.js';
import {Heightfield} from '../Templates/Waldweg/Terrain/Heightfield.js';
import {Random} from '../Templates/Waldweg/Terrain/Random.js';

/**
 * Generates a high-detail woodland ground texture using value-noise trail/moss blending
 * and an anti-tiled close-range PBR detail shader (color, relief, and roughness).
 */
export class DetailedGroundTexture {

    constructor() {
        this.heightfield = new Heightfield();
        this.random = new Random();
    }

    /**
     * Bakes the trail, moss and exposed forest soil into a deterministic sRGB texture.
     * @param {CanvasImageSource} groundImage Forest floor photograph used as a color reference.
     * @param {{width: number, depth: number}} size Terrain dimensions in scene units.
     * @returns {CanvasTexture}
     */
    createGroundTexture(groundImage, {width, depth}) {
        const {lerp, smoothstep} = MathUtils;
        const detail = document.createElement('canvas');
        detail.width = detail.height = 256;
        const detailContext = detail.getContext('2d');
        detailContext.drawImage(groundImage, 0, 0, detail.width, detail.height);
        const detailPixels = detailContext.getImageData(0, 0, detail.width, detail.height).data;

        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 2048;
        const context = canvas.getContext('2d');
        const image = context.createImageData(canvas.width, canvas.height);
        const noise = this.createNoise(229);
        const tileX = new Uint16Array(canvas.width);
        for (let column = 0; column < tileX.length; column++) {
            const x = width * (column / (canvas.width - 1) - 0.5);
            tileX[column] = Math.floor(MathUtils.euclideanModulo(x, GROUND_TILE_SIZE) / GROUND_TILE_SIZE * detail.width);
        }

        for (let row = 0; row < canvas.height; row++) {
            const z = GROUND_CENTER_Z + depth * (row / (canvas.height - 1) - 0.5);
            const trailX = this.heightfield.trailX(z);
            const trailWidth = lerp(0.73, 1.03, noise(17, z * 0.48));
            const detailY = Math.floor(MathUtils.euclideanModulo(z, GROUND_TILE_SIZE) / GROUND_TILE_SIZE * detail.height);
            for (let column = 0; column < canvas.width; column++) {
                const x = width * (column / (canvas.width - 1) - 0.5);
                const moisture = noise(x * 0.24, z * 0.24);
                const patches = noise(x * 1.15 + 31, z * 1.15 - 21);
                const edge = noise(x * 4.1, z * 4.1);
                const moss = smoothstep(moisture * 0.59 + patches * 0.41, 0.26, 0.77);
                const distance = Math.abs(x - trailX) + (patches - 0.5) * 0.37 + (edge - 0.5) * 0.18;
                const soil = 1 - smoothstep(distance, trailWidth - 0.28, trailWidth + 0.38);
                const sample = (detailY * detail.width + tileX[column]) * 4;
                const grain = (0.25 * detailPixels[sample] + 0.65 * detailPixels[sample + 1]
                    + 0.10 * detailPixels[sample + 2] - 132) * 0.28;
                const variation = grain + (patches - 0.5) * 20 + (edge - 0.5) * 8;
                const worn = 1 - moisture;
                const offset = (row * canvas.width + column) * 4;
                image.data[offset] = lerp(lerp(103, 69, moss), lerp(123, 151, worn), soil) + variation;
                image.data[offset + 1] = lerp(lerp(85, 88, moss), lerp(97, 124, worn), soil) + variation;
                image.data[offset + 2] = lerp(lerp(62, 47, moss), lerp(73, 98, worn), soil) + variation * 0.8;
                image.data[offset + 3] = 255;
            }
        }
        context.putImageData(image, 0, 0);
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = 8;
        return texture;
    }

    /**
     * Creates smooth, seeded value noise that can be sampled at fixed terrain coordinates.
     * @param {number} seed Seed for the noise lattice.
     * @returns {(x: number, z: number) => number}
     */
    createNoise(seed) {
        const random = this.random.createGenerator(seed);
        const lattice = Float32Array.from({length: 256 * 256}, random);
        const {lerp} = MathUtils;
        return (x, z) => {
            const ix = Math.floor(x);
            const iz = Math.floor(z);
            const row = (iz & 255) * 256;
            const nextRow = ((iz + 1) & 255) * 256;
            const left = ix & 255;
            const right = (ix + 1) & 255;
            const u = x - ix;
            const v = z - iz;
            const tx = u * u * (3 - 2 * u);
            const tz = v * v * (3 - 2 * v);
            return lerp(lerp(lattice[row + left], lattice[row + right], tx),
                lerp(lattice[nextRow + left], lattice[nextRow + right], tx), tz);
        };
    }

    /**
     * Uses the full-resolution photo for anti-tiled color, relief, and roughness at close range via TSL.
     * Upgrades a classic MeshStandardMaterial to MeshStandardNodeMaterial automatically when needed.
     * @param {import('three').MeshStandardMaterial | MeshStandardNodeMaterial} material Terrain material with a tiled photo bump map.
     * @returns {MeshStandardNodeMaterial | import('three').MeshStandardMaterial}
     */
    bindGroundDetail(material) {
        if (!material?.bumpMap) {
            return material;
        }
        const target = material.isNodeMaterial
            ? material
            : new MeshStandardNodeMaterial().copy(material);

        const bumpTex = target.bumpMap;
        const repeatUniform = uniform(bumpTex.repeat);
        const offsetUniform = uniform(bumpTex.offset);

        const waldwegHash = Fn(([cell]) => {
            const p = fract(vec3(cell.x, cell.y, cell.x).mul(0.1031)).toVar();
            p.addAssign(dot(p, vec3(p.y, p.z, p.x).add(33.33)));
            return fract(p.x.add(p.y).mul(p.z));
        });

        const waldwegNoise = Fn(([coord]) => {
            const cell = floor(coord);
            const fRaw = fract(coord);
            const f = fRaw.mul(fRaw).mul(float(3.0).sub(fRaw.mul(2.0)));
            return mix(
                mix(waldwegHash(cell), waldwegHash(cell.add(vec2(1.0, 0.0))), f.x),
                mix(waldwegHash(cell.add(vec2(0.0, 1.0))), waldwegHash(cell.add(vec2(1.0, 1.0))), f.x),
                f.y
            );
        });

        const detailUv = uv().mul(repeatUniform).add(offsetUniform);
        const turnedUv = vec2(
            detailUv.x.mul(0.80).sub(detailUv.y.mul(0.60)),
            detailUv.x.mul(0.60).add(detailUv.y.mul(0.80))
        ).mul(0.84).add(vec2(0.37, 0.16));
        const tileBlend = smoothstep(0.24, 0.76, waldwegNoise(detailUv.mul(0.62)));
        const waldwegGrain = mix(
            texture(bumpTex, detailUv).rgb,
            texture(bumpTex, turnedUv).rgb,
            tileBlend
        );
        const linearGrain = sRGBTransferEOTF(waldwegGrain);
        const tint = clamp(linearGrain.div(vec3(0.278, 0.243, 0.110)), 0.41, 1.85);
        const grainHeight = dot(waldwegGrain, vec3(0.27, 0.63, 0.10));

        target.colorNode = vec4(materialColor.rgb.mul(mix(vec3(1.0), tint, 0.74)), materialColor.a);
        target.roughnessNode = materialRoughness.mul(mix(0.83, 1.0, smoothstep(0.32, 0.72, grainHeight)));
        target.normalNode = bumpMap(grainHeight, materialReference('bumpScale', 'float'));
        target.needsUpdate = true;
        return target;
    }

}
