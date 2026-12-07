/**
 * Parses the binary GSLF v1 foliage payload containing four leaf templates and per-instance affine transforms.
 * All sections are little-endian and 4-byte aligned.
 */
export class LeafData {
    /**
     * @param {ArrayBuffer} raw Uncompressed GSLF v1 binary buffer.
     */
    constructor(raw) {
        const view = new DataView(raw);
        if (raw.byteLength < 24 || view.getUint32(0, true) !== 0x464c5347) {
            throw new Error('Ungültiger GSLF-Header für Blattdaten.');
        }
        if (view.getUint32(4, true) !== 1) {
            throw new Error('Nicht unterstützte GSLF-Version.');
        }

        const verticesPerLeaf = view.getUint32(8, true);
        const indicesPerLeaf = view.getUint32(12, true);
        const instances = view.getUint32(16, true);
        const templateCount = view.getUint32(20, true);
        if (verticesPerLeaf !== 12 || indicesPerLeaf !== 36
            || instances < 1 || instances > 5461 || templateCount < 1 || templateCount > 16) {
            throw new Error('Ungültige GSLF-Anzahl in den Blattdaten.');
        }

        const vertexWords = templateCount * verticesPerLeaf * 12;
        const indexWords = templateCount * indicesPerLeaf;
        const transformWords = instances * 12;
        if (raw.byteLength !== 24 + 4 * (vertexWords + indexWords + transformWords + instances)) {
            throw new Error('Ungültige GSLF-Dateigröße.');
        }

        const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
        let offset = 24;
        const readFloats = (count) => {
            const start = offset;
            offset += count * 4;
            return littleEndian
                ? new Float32Array(raw, start, count)
                : Float32Array.from({length: count}, (_, i) => view.getFloat32(start + i * 4, true));
        };
        const readUints = (count) => {
            const start = offset;
            offset += count * 4;
            return littleEndian
                ? new Uint32Array(raw, start, count)
                : Uint32Array.from({length: count}, (_, i) => view.getUint32(start + i * 4, true));
        };

        const vertices = readFloats(vertexWords);
        const indices = readUints(indexWords);
        const transforms = readFloats(transformWords);
        const templateIds = readUints(instances);

        if (!vertices.every(Number.isFinite) || !transforms.every(Number.isFinite)) {
            throw new Error('Nicht-finite Vertex- oder Transformationswerte in GSLF-Blattdaten.');
        }
        if (indices.some((index) => index >= verticesPerLeaf)) {
            throw new Error('Ungültiger Blatt-Vertex-Index in GSLF-Daten.');
        }
        if (templateIds.some((index) => index >= templateCount)) {
            throw new Error('Ungültige Blatt-Vorlagen-ID in GSLF-Daten.');
        }

        this.verticesPerLeaf = verticesPerLeaf;
        this.indicesPerLeaf = indicesPerLeaf;
        this.instances = instances;
        this.templateCount = templateCount;
        this.vertices = vertices;
        this.indices = indices;
        this.transforms = transforms;
        this.templateIds = templateIds;
    }

    /**
     * Expands per-template triangle indices into one flat index buffer covering all leaf instances.
     * @returns {Uint16Array}
     */
    expandIndices() {
        const indices = new Uint16Array(this.instances * this.indicesPerLeaf);
        for (let instance = 0; instance < this.instances; instance += 1) {
            const offset = this.templateIds[instance] * this.indicesPerLeaf;
            for (let i = 0; i < this.indicesPerLeaf; i += 1) {
                indices[instance * this.indicesPerLeaf + i] = instance * this.verticesPerLeaf + this.indices[offset + i];
            }
        }
        return indices;
    }
}
