import {CanvasTexture, MathUtils, SRGBColorSpace} from 'three';
import {GROUND_CENTER_Z, GROUND_TILE_SIZE} from '../../../Data/Constants.js';
import {Heightfield} from './Heightfield.js';
import {Random} from './Random.js';

export class GroundTexture {

    constructor() {
        this.heightfield = new Heightfield();
        this.random = new Random();
    }

    /**
     * Blends grass and soil into a reproducible color texture based on the trail centerline.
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

}
