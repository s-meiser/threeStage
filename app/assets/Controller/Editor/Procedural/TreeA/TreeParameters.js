import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {LeafData} from './LeafData.js';

/**
 * Decompresses and decodes the gzip + Meshopt procedural TreeA curve and foliage payload.
 */
export class TreeParameters {
    static CURVE_FLOATS = 24;

    /**
     * Slices and bounds-checks a byte range inside the decompressed payload.
     * @param {Uint8Array} payload Decompressed binary buffer.
     * @param {number[]} range [offset, length] byte slice.
     * @returns {Uint8Array}
     */
    take(payload, [offset, length]) {
        if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length)
            || offset < 0 || length < 1 || offset > payload.length - length) {
            throw new Error('Ungültiger Datenbereich in den TreeA-Parametern.');
        }
        return payload.subarray(offset, offset + length);
    }

    /**
     * Decodes a Meshopt-encoded vertex or index stream into a fresh ArrayBuffer.
     * @param {Uint8Array} payload Decompressed binary buffer.
     * @param {number[]} stream [offset, length, count, stride] descriptor.
     * @param {number} count Expected element count.
     * @param {number} stride Expected byte stride per element.
     * @param {'ATTRIBUTES' | 'INDICES'} [mode='ATTRIBUTES'] Meshopt decoding mode.
     * @returns {ArrayBuffer}
     */
    decodeStream(payload, stream, count, stride, mode = 'ATTRIBUTES') {
        if (stream[2] !== count || stream[3] !== stride) {
            throw new Error('Ungültiges Stream-Layout in den TreeA-Parametern.');
        }
        const buffer = new ArrayBuffer(count * stride);
        MeshoptDecoder.decodeGltfBuffer(new Uint8Array(buffer), count, stride, this.take(payload, stream), mode);
        return buffer;
    }

    /**
     * Converts quantized integer attribute rows into normalized floats in [-1, 1] or [0, 1].
     * @param {Int16Array | Uint16Array | Uint8Array} rows Interleaved quantized values.
     * @param {number} itemSize Output components per vertex.
     * @param {number} stride Input components per vertex.
     * @param {number} scale Normalization divisor.
     * @returns {Float32Array}
     */
    normalizedFloats(rows, itemSize, stride, scale) {
        const count = rows.length / stride;
        const output = new Float32Array(count * itemSize);
        for (let row = 0; row < count; row += 1) {
            for (let item = 0; item < itemSize; item += 1) {
                output[row * itemSize + item] = Math.max(-1, rows[row * stride + item] / scale);
            }
        }
        return output;
    }

    /**
     * Decodes one curve-parameterized trunk or branch mesh record.
     * @param {Uint8Array} payload Decompressed binary payload.
     * @param {object} record Mesh metadata entry from treea-meta.json.
     * @returns {object}
     */
    decodeMesh(payload, record) {
        const {streams, vertices, curveCount} = record;
        const curves = new Float32Array(this.take(payload, record.curves).slice().buffer);
        if (curves.length !== curveCount * TreeParameters.CURVE_FLOATS || !curves.every(Number.isFinite)) {
            throw new Error('Ungültige Kurvendaten in den TreeA-Parametern.');
        }
        const parameters = new Uint32Array(this.decodeStream(payload, record.parameters, vertices, 8));
        if (parameters.some((word, index) => index % 2 === 1 && (word >>> 16) >= curveCount)) {
            throw new Error('Ungültige Kurven-ID in den TreeA-Parametern.');
        }
        const indices = new Uint16Array(this.decodeStream(payload, streams.indices, streams.indices[2], 2, 'INDICES'));
        if (indices.length % 3 !== 0 || indices.some((index) => index >= vertices)) {
            throw new Error('Ungültiger Dreiecksindex in den TreeA-Parametern.');
        }

        const decodeAttribute = (range, stride) => this.decodeStream(payload, range, vertices, stride);
        const normal = this.normalizedFloats(new Int16Array(decodeAttribute(streams.normal, 8)), 3, 4, 32767);
        const tangent = this.normalizedFloats(new Int16Array(decodeAttribute(streams.tangent, 8)), 4, 4, 32767);
        const uv = this.normalizedFloats(new Uint16Array(decodeAttribute(streams.uv, 4)), 2, 2, 65535);
        const color = streams.color
            ? this.normalizedFloats(new Uint8Array(decodeAttribute(streams.color, 4)), 4, 4, 255)
            : null;

        return {...record, curves, parameters, indices, normal, tangent, uv, color};
    }

    /**
     * Gunzips a binary TreeA parameter archive and decodes all trunk, branch, and foliage buffers.
     * @param {object} meta Parsed treea-meta.json descriptor.
     * @param {ArrayBuffer} compressedGzip Raw gzip-compressed binary payload.
     * @returns {Promise<{name: string, meshes: Array<object>, foliage: object, leaves: LeafData}>}
     */
    async decode(meta, compressedGzip) {
        const stream = new Blob([compressedGzip]).stream().pipeThrough(new DecompressionStream('gzip'));
        const [buffer] = await Promise.all([new Response(stream).arrayBuffer(), MeshoptDecoder.ready]);
        if (buffer.byteLength !== meta.payloadBytes) {
            throw new Error('Ungültige Größe des entpackten TreeA-Payloads.');
        }
        const payload = new Uint8Array(buffer);
        return {
            name: meta.tree.name,
            meshes: meta.tree.meshes.map((record) => this.decodeMesh(payload, record)),
            foliage: meta.tree.foliage,
            leaves: new LeafData(this.take(payload, meta.tree.foliage.parameters).slice().buffer)
        };
    }
}
