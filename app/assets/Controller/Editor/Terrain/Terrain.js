import {Group, Mesh, MeshStandardMaterial, PlaneGeometry} from 'three';
import {DEFAULT_TERRAIN, DEFAULT_TERRAIN_MESH_MATERIAL, TERRAIN_LIMITS} from '../Data/Constants.js';

export class Terrain {
    static activeOperations = new WeakMap();
    static terrainProfiles = new WeakMap();

    constructor() {
        this.activeOperations = Terrain.activeOperations;
        this.terrainProfiles = Terrain.terrainProfiles;

        this.FLAT_PROFILE = {
            centerZ: 0,
            baseHeight: () => 0,
            onResize: null
        };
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
     * Evaluates vertex heights for the terrain's base profile and active operations, then updates bounds and normals.
     */
    applyTerrainHeights(geometry, baseHeight, operations = []) {
        const points = geometry.attributes.position;
        for (let i = 0; i < points.count; i++) {
            const x = points.getX(i);
            const z = points.getZ(i);
            let height = baseHeight(x, z);
            for (const operation of operations) {
                if (operation.type === 'gaussianHill') {
                    height += this.gaussianHill(operation, x, z);
                }
            }
            points.setY(i, height);
        }
        points.needsUpdate = true;
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
    }

    /**
     * Builds a horizontal terrain plane geometry with its base height profile and active operations.
     */
    createTerrainGeometry({width, height, widthSegments, heightSegments}, profile, operations = []) {
        const geometry = new PlaneGeometry(width, height, widthSegments, heightSegments);
        geometry.rotateX(-Math.PI / 2);
        if (profile.centerZ !== 0) {
            geometry.translate(0, 0, profile.centerZ);
        }
        this.applyTerrainHeights(geometry, profile.baseHeight, operations);
        return geometry;
    }

    /**
     * Creates a terrain mesh inside a named landscape group and registers its profile for resizing and sculpting.
     */
    createManagedTerrain(size, material, options = {}) {
        const profile = {...this.FLAT_PROFILE, ...options};
        const geometry = this.createTerrainGeometry(size, profile);
        const terrain = new Mesh(geometry, material);
        terrain.name = 'Terrain';
        terrain.receiveShadow = true;

        const landscape = new Group();
        landscape.name = 'Landschaft';
        landscape.add(terrain);

        this.terrainProfiles.set(terrain, profile);
        return terrain;
    }

    /**
     * Applies editable terrain operations to the live terrain mesh and retains them across resizes.
     */
    updateTerrain(terrain, operations = []) {
        const profile = this.terrainProfiles.get(terrain) ?? this.FLAT_PROFILE;
        const snapshot = [...operations].map((operation) => ({...operation}));
        this.activeOperations.set(terrain, snapshot);
        this.applyTerrainHeights(terrain.geometry, profile.baseHeight, snapshot);
    }

    /**
     * Rebuilds the ground grid when dimensions or segments change in the editor.
     */
    resizeTerrain(terrain, size) {
        const previous = terrain.geometry;
        if (Object.keys(TERRAIN_LIMITS).every((key) => size[key] === previous.parameters[key])) {
            return;
        }
        const profile = this.terrainProfiles.get(terrain) ?? this.FLAT_PROFILE;
        const geometry = this.createTerrainGeometry(size, profile, this.activeOperations.get(terrain) ?? []);
        if (profile.onResize) {
            try {
                profile.onResize(terrain, size, previous.parameters);
            } catch (error) {
                geometry.dispose();
                throw error;
            }
        }
        terrain.geometry = geometry;
        for (const child of terrain.children) {
            if (child.userData?.syncTerrainGeometry) {
                child.geometry = geometry;
            }
        }
        previous.dispose();
    }

    /**
     * Creates a neutral, flat ground plane for an empty editor scene without loading template textures.
     */
    async loadFlatTerrain(signal, size = DEFAULT_TERRAIN) {
        signal.throwIfAborted();
        const material = new MeshStandardMaterial(
            DEFAULT_TERRAIN_MESH_MATERIAL
        );
        return this.createManagedTerrain(size, material);
    }

}


