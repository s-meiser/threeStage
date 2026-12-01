import {Color, MathUtils} from 'three';
import {STONE_ASSET} from '../../../Data/Constants.js';
import {Heightfield} from './Heightfield.js';
import {Random} from './Random.js';

export class GenerateScatter {

    constructor() {
        this.heightfield = new Heightfield();
        this.random = new Random();
    }

    /**
     * Generates the grass and stone placement list for a woodland template.
     */
    generateScatter(assets) {
        const {lerp} = MathUtils;
        const placements = [];
        const nextRandom = this.random.createGenerator(9828);
        for (const [asset, {height}] of assets) {
            if (asset === STONE_ASSET) {
                continue;
            }
            const tall = asset.startsWith('tall_');
            const count = tall ? 260 : 1470;
            for (let i = 0; i < count; i++) {
                const z = lerp(-29, 14, nextRandom());
                const side = nextRandom() < .5 ? -1 : 1;
                const border = 1.08 + .25 * Math.sin(z * 1.21 + side);
                const x = this.heightfield.trailX(z) + side * (border + (tall ? 4.6 : 18) * nextRandom() ** 1.7);
                const patch = .5 + .5 * Math.sin(x * .81 + z * .57) * Math.cos(z * 1.06);
                const size = (tall ? lerp(.48, .92, nextRandom()) : lerp(.11, .37, nextRandom())) / height;
                const width = (tall ? 1 : lerp(1.07, 1.63, patch)) * size;
                const angle = nextRandom() * Math.PI * 2;
                const warmth = .62 * patch + .38 * nextRandom();
                placements.push({
                    id: `${asset}-${i + 1}`,
                    asset,
                    material: null,
                    position: [x, this.heightfield.groundHeight(x, z) - .035, z],
                    rotation: [0, angle, 0],
                    scale: [width, size, width],
                    color: [lerp(.78, 1.17, warmth), lerp(.91, .98, warmth), lerp(.7, .55, warmth)]
                });
            }
        }
        this.addStones(placements);
        return placements;
    }

    /**
     * Adds seeded stone placements to the initial meadow.
     */
    addStones(placements) {
        const {lerp} = MathUtils;
        const nextRandom = this.random.createGenerator(7203);
        const tint = new Color();
        for (let i = 0; i < 260; i++) {
            const z = lerp(-25, 14, nextRandom());
            const x = this.heightfield.trailX(z) + (nextRandom() - .5) * 20;
            const inPath = Math.abs(x - this.heightfield.trailX(z)) < 1.25;
            const size = inPath ? lerp(.013, .07, nextRandom()) : lerp(.035, .24, nextRandom() ** 2.5);
            placements.push({
                id: `${STONE_ASSET}-${i + 1}`,
                asset: STONE_ASSET,
                material: null,
                position: [x, this.heightfield.groundHeight(x, z) - size * .16, z],
                rotation: [nextRandom(), nextRandom() * Math.PI * 2, nextRandom()],
                scale: [size * 1.6, size * .68, size],
                color: tint.setHSL(.1, .13, .075 + nextRandom() * .16).toArray()
            });
        }
    }

}
