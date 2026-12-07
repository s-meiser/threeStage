import {
    BufferAttribute, BufferGeometry, DoubleSide, Group, LinearFilter, LinearMipmapLinearFilter,
    Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Texture
} from 'three';
import {Resources} from '../../Assets/Resources.js';
import {TreeParameters} from './TreeParameters.js';

/**
 * Reconstructs the procedural curve-and-instance TreeA model on the CPU into standard WebGL-compatible
 * Three.js meshes with exact bounding boxes, raycast picking, shadows, and editable MeshStandardMaterials.
 */
export class TreeAReconstruction {

    constructor() {
        this.parametersDecoder = new TreeParameters();
        this.resources = new Resources();
    }

    /**
     * Loads treea-meta.json, decodes its gzip/Meshopt parameters, loads WebP textures, and builds a Three.js Group.
     * @param {string} metaUrl Fetchable URL to treea-meta.json.
     * @param {AbortSignal} signal Aborts in-flight fetches when the scene closes or switches templates.
     * @returns {Promise<Group>}
     */
    async load(metaUrl, signal) {
        const resolvedMetaUrl = new URL(metaUrl, window.location.origin);
        const metaResponse = await fetch(resolvedMetaUrl, {signal});
        if (!metaResponse.ok) {
            throw new Error(`TreeA-Metadaten fehlen: ${metaUrl} (${metaResponse.status})`);
        }
        const meta = await metaResponse.json();
        signal.throwIfAborted();

        const paramsUrl = new URL(meta.parametersFile, resolvedMetaUrl);
        const textureUrls = (meta.textures ?? []).map((relativePath) => new URL(relativePath, resolvedMetaUrl));

        const [paramsResult, texturesResult] = await Promise.allSettled([
            this.fetchBinary(paramsUrl, signal).then((compressed) => this.parametersDecoder.decode(meta, compressed)),
            this.loadTextures(textureUrls, signal)
        ]);

        if (texturesResult.status === 'rejected') {
            throw texturesResult.reason;
        }
        const textures = texturesResult.value;

        if (signal.aborted || paramsResult.status === 'rejected') {
            this.disposeTextures(textures);
            signal.throwIfAborted();
            throw paramsResult.reason;
        }

        const root = this.buildSceneGroup(paramsResult.value, textures);
        if (signal.aborted) {
            this.resources.disposeObjects(root);
            signal.throwIfAborted();
        }
        return root;
    }

    /**
     * Downloads a binary file as an ArrayBuffer with abort support.
     * @param {URL} url Resource URL.
     * @param {AbortSignal} signal Abort signal.
     * @returns {Promise<ArrayBuffer>}
     */
    async fetchBinary(url, signal) {
        const response = await fetch(url, {signal});
        if (!response.ok) {
            throw new Error(`TreeA-Parameter fehlen: ${url.pathname} (${response.status})`);
        }
        return response.arrayBuffer();
    }

    /**
     * Fetches and decodes all WebP textures in parallel.
     * @param {URL[]} urls Texture URLs (grouped in triplets: baseColor, normal, metallicRoughness).
     * @param {AbortSignal} signal Abort signal.
     * @returns {Promise<Texture[]>}
     */
    async loadTextures(urls, signal) {
        const results = await Promise.allSettled(urls.map(async (url) => {
            const response = await fetch(url, {signal});
            if (!response.ok) {
                throw new Error(`TreeA-Textur fehlt: ${url.pathname} (${response.status})`);
            }
            const blob = await response.blob();
            return createImageBitmap(blob, {premultiplyAlpha: 'none', colorSpaceConversion: 'none'});
        }));

        const failure = results.find((result) => result.status === 'rejected');
        if (signal.aborted || failure) {
            for (const result of results) {
                if (result.status === 'fulfilled') {
                    result.value.close();
                }
            }
            signal.throwIfAborted();
            throw failure.reason;
        }

        return results.map((result, index) => {
            const texture = new Texture(result.value);
            texture.flipY = false;
            texture.magFilter = LinearFilter;
            texture.minFilter = LinearMipmapLinearFilter;
            texture.wrapS = RepeatWrapping;
            texture.wrapT = RepeatWrapping;
            if (index % 3 === 0) {
                texture.colorSpace = SRGBColorSpace;
            }
            texture.needsUpdate = true;
            return texture;
        });
    }

    /**
     * Builds the complete Three.js Group containing trunk, branch, and foliage meshes from decoded buffers.
     * @param {{name: string, meshes: Array<object>, foliage: object, leaves: import('./LeafData.js').LeafData}} data
     * Decoded tree parameter data.
     * @param {Texture[]} [textures=[]] Loaded texture triplets (optional for headless geometry tests).
     * @returns {Group}
     */
    buildSceneGroup(data, textures = []) {
        const root = new Group();
        root.name = data.name || 'TreeA_Procedural';

        const materialOptions = (tripletIndex) => {
            const [map = null, normalMap = null, metallicRoughness = null] = textures.slice(
                tripletIndex * 3,
                tripletIndex * 3 + 3
            );
            return {
                side: DoubleSide,
                map,
                normalMap,
                metalnessMap: metallicRoughness,
                roughnessMap: metallicRoughness,
                metalness: 0,
                roughness: 1
            };
        };

        for (const [index, record] of data.meshes.entries()) {
            const geometry = this.buildCurveGeometry(record);
            const material = new MeshStandardMaterial({
                ...materialOptions(index),
                vertexColors: geometry.hasAttribute('color')
            });
            const mesh = new Mesh(geometry, material);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            this.applyPlacement(mesh, record);
            root.add(mesh);
        }

        const leafGeometry = this.buildLeafGeometry(data.leaves);
        const leafMaterial = new MeshStandardMaterial({
            ...materialOptions(2),
            transparent: false,
            alphaTest: .4,
            depthWrite: true
        });
        const leafMesh = new Mesh(leafGeometry, leafMaterial);
        leafMesh.name = 'Reconstructed leaves';
        leafMesh.castShadow = true;
        leafMesh.receiveShadow = true;

        const foliageAnchor = new Group();
        this.applyPlacement(foliageAnchor, data.foliage);
        foliageAnchor.add(leafMesh);
        root.add(foliageAnchor);

        return root;
    }

    /**
     * Reconstructs vertex positions on the CPU from cubic curves and quantized cross-section coordinates.
     * @param {object} data Decoded curve mesh record.
     * @returns {BufferGeometry}
     */
    buildCurveGeometry(data) {
        const {vertices: count, parameters, curves} = data;
        const positions = new Float32Array(count * 3);

        for (let i = 0; i < count; i += 1) {
            const w0 = parameters[i * 2];
            const w1 = parameters[i * 2 + 1];
            const t = (w0 & 65535) / 65535;
            const u = ((w0 >>> 16) - 32767) / 32767;
            const v = ((w1 & 65535) - 32767) / 32767;
            const base = (w1 >>> 16) * 24;

            for (let axis = 0; axis < 3; axis += 1) {
                const r0 = curves[base + axis];
                const r1 = curves[base + 4 + axis];
                const r2 = curves[base + 8 + axis];
                const r3 = curves[base + 12 + axis];
                const r4 = curves[base + 16 + axis];
                const r5 = curves[base + 20 + axis];
                const center = ((r3 * t + r2) * t + r1) * t + r0;
                positions[i * 3 + axis] = center + r4 * u + r5 * v;
            }
        }

        const geometry = new BufferGeometry();
        geometry.setIndex(new BufferAttribute(data.indices, 1));
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new BufferAttribute(data.normal, 3));
        geometry.setAttribute('tangent', new BufferAttribute(data.tangent, 4));
        geometry.setAttribute('uv', new BufferAttribute(data.uv, 2));
        if (data.color) {
            geometry.setAttribute('color', new BufferAttribute(data.color, 4));
        }
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        return geometry;
    }

    /**
     * Expands all instanced foliage templates on the CPU with affine position, cofactor normal, and tangent transforms.
     * @param {import('./LeafData.js').LeafData} leafData Parsed GSLF leaf templates and instance transforms.
     * @returns {BufferGeometry}
     */
    buildLeafGeometry(leafData) {
        const {instances, verticesPerLeaf, vertices, transforms, templateIds} = leafData;
        const vertexCount = instances * verticesPerLeaf;
        const positions = new Float32Array(vertexCount * 3);
        const normals = new Float32Array(vertexCount * 3);
        const tangents = new Float32Array(vertexCount * 4);
        const uvs = new Float32Array(vertexCount * 2);

        for (let leaf = 0; leaf < instances; leaf += 1) {
            const tBase = leaf * 12;
            const ax = transforms[tBase];
            const ay = transforms[tBase + 1];
            const az = transforms[tBase + 2];
            const aw = transforms[tBase + 3];
            const bx = transforms[tBase + 4];
            const by = transforms[tBase + 5];
            const bz = transforms[tBase + 6];
            const bw = transforms[tBase + 7];
            const cx = transforms[tBase + 8];
            const cy = transforms[tBase + 9];
            const cz = transforms[tBase + 10];
            const cw = transforms[tBase + 11];

            // Cofactor matrix columns for normal transformation (normalized A^-T for positive determinants).
            const yzx = by * cz - bz * cy;
            const yzy = bz * cx - bx * cz;
            const yzz = bx * cy - by * cx;

            const zxx = cy * az - cz * ay;
            const zxy = cz * ax - cx * az;
            const zxz = cx * ay - cy * ax;

            const xyx = ay * bz - az * by;
            const xyy = az * bx - ax * bz;
            const xyz = ax * by - ay * bx;

            const templateOffset = templateIds[leaf] * verticesPerLeaf;
            for (let corner = 0; corner < verticesPerLeaf; corner += 1) {
                const outIdx = leaf * verticesPerLeaf + corner;
                const vBase = (templateOffset + corner) * 12;

                const px = vertices[vBase];
                const py = vertices[vBase + 1];
                const pz = vertices[vBase + 2];
                const u = vertices[vBase + 3];

                const nx = vertices[vBase + 4];
                const ny = vertices[vBase + 5];
                const nz = vertices[vBase + 6];
                const v = vertices[vBase + 7];

                const tx = vertices[vBase + 8];
                const ty = vertices[vBase + 9];
                const tz = vertices[vBase + 10];
                const tw = vertices[vBase + 11];

                positions[outIdx * 3] = ax * px + bx * py + cx * pz + aw;
                positions[outIdx * 3 + 1] = ay * px + by * py + cy * pz + bw;
                positions[outIdx * 3 + 2] = az * px + bz * py + cz * pz + cw;

                let nnx = yzx * nx + zxx * ny + xyx * nz;
                let nny = yzy * nx + zxy * ny + xyy * nz;
                let nnz = yzz * nx + zxz * ny + xyz * nz;
                const nLen = Math.hypot(nnx, nny, nnz) || 1;
                nnx /= nLen;
                nny /= nLen;
                nnz /= nLen;
                normals[outIdx * 3] = nnx;
                normals[outIdx * 3 + 1] = nny;
                normals[outIdx * 3 + 2] = nnz;

                const atx = ax * tx + bx * ty + cx * tz;
                const aty = ay * tx + by * ty + cy * tz;
                const atz = az * tx + bz * ty + cz * tz;
                const dot = nnx * atx + nny * aty + nnz * atz;
                let otx = atx - nnx * dot;
                let oty = aty - nny * dot;
                let otz = atz - nnz * dot;
                const tLen = Math.hypot(otx, oty, otz) || 1;
                otx /= tLen;
                oty /= tLen;
                otz /= tLen;
                tangents[outIdx * 4] = otx;
                tangents[outIdx * 4 + 1] = oty;
                tangents[outIdx * 4 + 2] = otz;
                tangents[outIdx * 4 + 3] = tw;

                uvs[outIdx * 2] = u;
                uvs[outIdx * 2 + 1] = v;
            }
        }

        const geometry = new BufferGeometry();
        geometry.setIndex(new BufferAttribute(leafData.expandIndices(), 1));
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new BufferAttribute(normals, 3));
        geometry.setAttribute('tangent', new BufferAttribute(tangents, 4));
        geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        return geometry;
    }

    /**
     * Applies a serialized 4x4 placement matrix while keeping TRS editable in the ThreeStage inspector.
     * @param {import('three').Object3D} object Target mesh or group.
     * @param {{name: string, matrix: number[]}} placement Placement metadata from treea-meta.json.
     */
    applyPlacement(object, placement) {
        object.name = placement.name;
        object.matrix.fromArray(placement.matrix);
        object.matrix.decompose(object.position, object.quaternion, object.scale);
        object.updateMatrix();
    }

    /**
     * Disposes loaded WebP textures and their underlying ImageBitmaps on abort or error.
     * @param {Texture[]} textures Texture list to dispose.
     */
    disposeTextures(textures) {
        for (const texture of textures) {
            texture.source.data?.close?.();
            texture.dispose();
        }
    }
}
