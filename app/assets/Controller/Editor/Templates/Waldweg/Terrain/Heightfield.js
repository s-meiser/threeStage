import {MathUtils} from 'three';

export class Heightfield {

    /**
     * Determines the trail centerline for geometry, texturing, and object placement.
     */
    trailX(z) {
        return 2.9 + 1.65 * Math.sin(-z * .27 + .75) - z * .13;
    }

    /**
     * Combines the hills, slope, ridge, and small ground ripples of the woodland trail.
     */
    groundHeight(x, z) {
        const {smoothstep} = MathUtils;
        const treeHill = 1.85 * Math.exp(-((x - .65) ** 2 / 21 + (z + 3.2) ** 2 / 30));
        const leftSlope = -2.8 * smoothstep(-x, 1.5, 17);
        const farHill = 2.3 * Math.exp(-((x - 12) ** 2 / 85 + (z + 16) ** 2 / 95));
        const ridge = 5.0 * smoothstep(-z, 16, 52) * (.72 + .28 * Math.sin(x * .15 + z * .12));
        const edge = smoothstep(Math.abs(x - this.trailX(z)), .5, 1.8);
        const detail = .26 * Math.sin(x * .64 + z * .4) + .18 * Math.sin(x * 1.2 - z * .85);
        return treeHill + leftSlope + farHill + ridge + detail * edge - z * .066;
    }

    /**
     * Evaluates a Gaussian hill or depression around its XZ center.
     */
    gaussianHill({x: centerX, z: centerZ, radius, strength}, x, z) {
        if (strength === 0) {
            return 0;
        }
        const distanceSquared = (x - centerX) ** 2 + (z - centerZ) ** 2;
        return strength * Math.exp(-distanceSquared / (radius ** 2));
    }

    /**
     * Combines the base ground profile with editable terrain operations.
     */
    terrainHeight(x, z, operations = []) {
        let height = this.groundHeight(x, z);
        for (const operation of operations) {
            if (operation.type === 'gaussianHill') {
                height += this.gaussianHill(operation, x, z);
            }
        }
        return height;
    }

}
