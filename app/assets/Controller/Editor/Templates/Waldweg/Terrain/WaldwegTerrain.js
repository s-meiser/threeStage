import {DEFAULT_TERRAIN, GROUND_CENTER_Z} from '../../../Data/Constants.js';
import {Terrain} from '../../../Terrain/Terrain.js';
import {TerrainMaterialCatalog} from '../../../Terrain/TerrainMaterialCatalog.js';
import {GroundTexture} from './GroundTexture.js';
import {Heightfield} from './Heightfield.js';

export class WaldwegTerrain {

    constructor() {
        this.terrain = new Terrain();
        this.materialCatalog = new TerrainMaterialCatalog();
        this.groundTexture = new GroundTexture();
        this.heightfield = new Heightfield();
    }

    /**
     * Loads the woodland trail terrain using the global `waldweg-pbr` 3-layer PBR texture template.
     */
    async loadWaldwegTerrain(signal, size = DEFAULT_TERRAIN) {
        const {width, height: depth} = size;
        const {material, controller} = await this.materialCatalog.createPresetMaterial(
            'waldweg-pbr',
            {width, depth},
            GROUND_CENTER_Z,
            signal
        );

        const terrain = this.terrain.createManagedTerrain(size, material, {
            centerZ: GROUND_CENTER_Z,
            baseHeight: (x, z) => this.heightfield.groundHeight(x, z),
            onResize: (meadow, nextSize, previousSize) => {
                if (nextSize.width === previousSize.width && nextSize.height === previousSize.height) {
                    return;
                }
                const {map, bumpMap} = meadow.material;
                if (map && bumpMap?.image) {
                    const updatedOverview = this.groundTexture.createGroundTexture(bumpMap.image, {
                        width: nextSize.width,
                        depth: nextSize.height
                    }, 512);
                    map.image = updatedOverview.image;
                    map.needsUpdate = true;
                    updatedOverview.dispose();
                }

                const activeController = TerrainMaterialCatalog.getController(meadow);
                activeController?.rebuildSplat({width: nextSize.width, depth: nextSize.height});

                if (bumpMap) {
                    bumpMap.repeat.x *= nextSize.width / previousSize.width;
                    bumpMap.repeat.y *= nextSize.height / previousSize.height;
                }
            }
        });

        TerrainMaterialCatalog.registerController(terrain, controller);
        return terrain;
    }

}
