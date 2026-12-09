import {MODEL_DIRECTORY} from '../Data/Constants.js';

export class Manifest {

    constructor() {
        this.assets = {
            models: {
                tree: `${MODEL_DIRECTORY}nature/treea.webp.glb`,
                sign: `${MODEL_DIRECTORY}props/a_welcoming_sign.webp.glb`,
                stone: `${MODEL_DIRECTORY}nature/granite_stone_brown_scale_10.webp.glb`,
                grass: `${MODEL_DIRECTORY}nature/meadow-grass.webp.glb`,
                'grass-tuft': `${MODEL_DIRECTORY}nature/grass_free_download.webp.glb`
            },
            textures: {
                ground: new URL('../../../images/trail/forest-ground.webp', import.meta.url).pathname,
                pbr: {
                    ground: {
                        diff: '/build/images/trail/pbr/forest_ground_01_diff.webp',
                        nor: '/build/images/trail/pbr/forest_ground_01_nor.webp',
                        rdh: '/build/images/trail/pbr/forest_ground_01_rdh.webp'
                    },
                    trail: {
                        diff: '/build/images/trail/pbr/rocky_trail_diff.webp',
                        nor: '/build/images/trail/pbr/rocky_trail_nor.webp',
                        rdh: '/build/images/trail/pbr/rocky_trail_rdh.webp'
                    },
                    leaves: {
                        diff: '/build/images/trail/pbr/forest_leaves_02_diff.webp',
                        nor: '/build/images/trail/pbr/forest_leaves_02_nor.webp',
                        rdh: '/build/images/trail/pbr/forest_leaves_02_rdh.webp'
                    }
                }
            },
            images: {
                fallback: new URL('../../../images/trail/woodland.webp', import.meta.url).pathname
            },
            fonts: {
                jetBrainsMono: new URL('../../../fonts/JetBrains_Mono/JetBrainsMono-latin-500.woff2', import.meta.url).pathname
            }
        };
    }

    /**
     * Returns the configured asset URL catalog.
     */
    getAssets() {
        return this.assets;
    }

}
