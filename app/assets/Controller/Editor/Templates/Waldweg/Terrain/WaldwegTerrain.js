import {MeshStandardMaterial, RepeatWrapping, TextureLoader} from 'three';
import {Manifest} from '../../../Assets/Manifest.js';
import {DEFAULT_TERRAIN, GROUND_CENTER_Z, GROUND_TILE_SIZE} from '../../../Data/Constants.js';
import {Terrain} from '../../../Terrain/Terrain.js';
import {GroundTexture} from './GroundTexture.js';
import {Heightfield} from './Heightfield.js';

export class WaldwegTerrain {

    constructor() {
        this.manifest = new Manifest();
        this.terrain = new Terrain();
        this.groundTexture = new GroundTexture();
        this.heightfield = new Heightfield();
    }

    /**
     * Loads the woodland trail terrain template with its procedural hill profile and path texture.
     */
    async loadWaldwegTerrain(signal, size = DEFAULT_TERRAIN) {
        const groundDetail = await new TextureLoader().loadAsync(this.manifest.getAssets().textures.ground);
        if (signal.aborted) {
            groundDetail.dispose();
            signal.throwIfAborted();
        }
        const {width, height: depth} = size;
        groundDetail.wrapS = groundDetail.wrapT = RepeatWrapping;
        groundDetail.repeat.set(width / GROUND_TILE_SIZE, depth / GROUND_TILE_SIZE);
        groundDetail.anisotropy = 4;

        const material = new MeshStandardMaterial({
            map: this.groundTexture.createGroundTexture(groundDetail.image, {width, depth}),
            bumpMap: groundDetail
        });

        return this.terrain.createManagedTerrain(size, material, {
            centerZ: GROUND_CENTER_Z,
            baseHeight: (x, z) => this.heightfield.groundHeight(x, z),
            onResize: (meadow, nextSize, previousSize) => {
                if (nextSize.width === previousSize.width && nextSize.height === previousSize.height) {
                    return;
                }
                const {map, bumpMap} = meadow.material;
                const updatedMap = this.groundTexture.createGroundTexture(bumpMap.image, {
                    width: nextSize.width,
                    depth: nextSize.height
                });
                map.image = updatedMap.image;
                map.needsUpdate = true;
                updatedMap.dispose();
                bumpMap.repeat.x *= nextSize.width / previousSize.width;
                bumpMap.repeat.y *= nextSize.height / previousSize.height;
            }
        });
    }

}
