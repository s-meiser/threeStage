import {CanvasTexture, MathUtils, NoColorSpace, SRGBColorSpace} from 'three';
import {GROUND_CENTER_Z, GROUND_TILE_SIZE} from '../../../Data/Constants.js';
import {Heightfield} from './Heightfield.js';
import {Random} from './Random.js';

export class GroundTexture {

    constructor() {
        this.heightfield = new Heightfield();
        this.random = new Random();
    }

    /**
     * Blends grass and soil into a reproducible overview color texture (used as GLB export fallback).
     * @param {CanvasImageSource} groundImage Ground photograph reference.
     * @param {{width: number, depth: number}} size Terrain dimensions in scene meters.
     * @param {number} [resolution=1024] Square output canvas resolution.
     * @returns {CanvasTexture}
     */
    createGroundTexture(groundImage, {width, depth}, resolution = 1024) {
        const {lerp, smoothstep} = MathUtils;
        const detail = document.createElement('canvas');
        detail.width = detail.height = 256;
        const detailContext = detail.getContext('2d');
        detailContext.drawImage(groundImage, 0, 0, detail.width, detail.height);
        const detailPixels = detailContext.getImageData(0, 0, detail.width, detail.height).data;

        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = resolution;
        const context = canvas.getContext('2d');
        const image = context.createImageData(canvas.width, canvas.height);
        const nextRandom = this.random.createGenerator(229);

        for (let row = 0; row < canvas.height; row++) {
            const z = GROUND_CENTER_Z + depth * (row / (canvas.height - 1) - .5);
            const path = this.heightfield.trailX(z);
            const detailY = Math.floor(MathUtils.euclideanModulo(z, GROUND_TILE_SIZE) / GROUND_TILE_SIZE * detail.height);
            for (let column = 0; column < canvas.width; column++) {
                const x = width * (column / (canvas.width - 1) - .5);
                const patch = .5 + .28 * Math.sin(x * .95 - z * .64) * Math.cos(z * 1.21)
                    + .12 * Math.cos(x * 3.7 + z * 2.5);
                const detailX = Math.floor(MathUtils.euclideanModulo(x, GROUND_TILE_SIZE) / GROUND_TILE_SIZE * detail.width);
                const sample = (detailY * detail.width + detailX) * 4;
                const textureGrain = (.27 * detailPixels[sample] + .63 * detailPixels[sample + 1]
                    + .1 * detailPixels[sample + 2] - 95) * .62;
                const soil = 1 - smoothstep(Math.abs(x - path) + (patch - .5) * .9 + textureGrain * .014, .52, 1.3);
                const offset = (row * canvas.width + column) * 4;
                const variation = (nextRandom() - .5) * 11 + patch * 23 + textureGrain;
                image.data[offset] = lerp(69, 132, soil) + variation;
                image.data[offset + 1] = lerp(77, 112, soil) + variation;
                image.data[offset + 2] = lerp(48, 89, soil) + variation * .8;
                image.data[offset + 3] = 255;
            }
        }
        context.putImageData(image, 0, 0);
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.anisotropy = 4;
        return texture;
    }

    /**
     * Generates a linear RGBA splat mask for 3-layer PBR woodland terrain blending:
     * R = rocky trail path, G = mossy forest ground, B = fallen forest leaves (around TreeA & trail edges),
     * A = low-frequency macro woodland variation.
     * @param {{width: number, depth: number}} size Terrain dimensions in scene meters.
     * @param {object} [options] Optional splat distribution parameters and resolution.
     * @returns {CanvasTexture}
     */
    createSplatTexture({width, depth}, options = {}) {
        const {
            resolution = 512,
            centerZ = GROUND_CENTER_Z,
            trailWidth = 1.05,
            trailSoftness = 0.50,
            trailEdgeNoise = 0.78,
            leavesTreeX = 0.65,
            leavesTreeZ = -2.9,
            leavesTreeRadius = 9.5,
            leavesTreeStrength = 0.92,
            leavesShoulderStrength = 0.72,
            leavesForestStrength = 0.55
        } = typeof options === 'number' ? {resolution: options} : options;

        const {clamp, smoothstep} = MathUtils;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = resolution;
        const context = canvas.getContext('2d');
        const image = context.createImageData(resolution, resolution);

        const hasTrail = trailWidth > 0.001;
        const trailEdge0 = Math.max(0.05, trailWidth - Math.max(0.02, trailSoftness));
        const trailEdge1 = Math.max(trailEdge0 + 0.05, trailWidth + Math.max(0.02, trailSoftness));
        const hasTreeLeaves = leavesTreeRadius > 0.05 && leavesTreeStrength > 0.001;
        const treeInnerRadius = Math.max(0.25, leavesTreeRadius * (2.2 / 9.5));

        for (let row = 0; row < resolution; row++) {
            const z = centerZ + depth * (row / (resolution - 1) - 0.5);
            const pathX = this.heightfield.trailX(z);
            for (let column = 0; column < resolution; column++) {
                const x = width * (column / (resolution - 1) - 0.5);

                const macroA = 0.5 + 0.5 * Math.sin(x * 0.17 + z * 0.13) * Math.cos(x * 0.11 - z * 0.19);
                const patch = 0.5
                    + 0.28 * Math.sin(x * 0.95 - z * 0.64) * Math.cos(z * 1.21)
                    + 0.14 * Math.cos(x * 2.4 + z * 1.9);
                const fine = 0.5 + 0.5 * Math.sin(x * 1.7 + z * 2.3) * Math.cos(x * 2.1 - z * 1.4);

                const distToPath = Math.abs(x - pathX) + (patch - 0.5) * trailEdgeNoise;
                const trailWeight = hasTrail ? 1 - smoothstep(distToPath, trailEdge0, trailEdge1) : 0;

                // Concentrate autumn leaves organically under TreeA, along path shoulders, and in dappled pockets
                const distToTree = Math.hypot(x - leavesTreeX, z - leavesTreeZ);
                const treeLeafRing = hasTreeLeaves
                    ? (1 - smoothstep(distToTree + (patch - 0.5) * 2.4, treeInnerRadius, leavesTreeRadius)) * leavesTreeStrength
                    : 0;
                const shoulderLeaves = hasTrail && leavesShoulderStrength > 0.001
                    ? smoothstep(distToPath, Math.max(0.2, trailEdge0 + 0.35), trailEdge1 + 0.35)
                        * (1 - smoothstep(distToPath, trailEdge1 + 0.65, trailEdge1 + 3.05))
                        * fine * leavesShoulderStrength
                    : 0;
                const forestPockets = leavesForestStrength > 0.001
                    ? smoothstep(patch * 0.65 + fine * 0.35, 0.58, 0.88) * leavesForestStrength
                    : 0;
                const rawLeaves = clamp(Math.max(treeLeafRing, shoulderLeaves, forestPockets), 0, 1) * (1 - trailWeight * 0.82);

                const remain = Math.max(0, 1 - trailWeight);
                const leavesWeight = clamp(rawLeaves, 0, remain);
                const groundWeight = Math.max(0, remain - leavesWeight);

                const sum = trailWeight + groundWeight + leavesWeight || 1;
                const offset = (row * resolution + column) * 4;
                image.data[offset] = Math.round((trailWeight / sum) * 255);
                image.data[offset + 1] = Math.round((groundWeight / sum) * 255);
                image.data[offset + 2] = Math.round((leavesWeight / sum) * 255);
                image.data[offset + 3] = Math.round(clamp(macroA * 0.7 + patch * 0.3, 0, 1) * 255);
            }
        }

        context.putImageData(image, 0, 0);
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = NoColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

}
