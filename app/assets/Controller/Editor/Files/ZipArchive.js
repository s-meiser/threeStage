export class ZipArchive {

    constructor() {
        this.entries = [];
        this.encoder = new TextEncoder();
        this.crcTable = this.buildCrcTable();
    }

    /**
     * Precomputes the standard IEEE 802.3 CRC-32 lookup table.
     */
    buildCrcTable() {
        const table = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            let value = i;
            for (let bit = 0; bit < 8; bit++) {
                value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
            }
            table[i] = value >>> 0;
        }
        return table;
    }

    /**
     * Computes the unsigned 32-bit CRC checksum of a byte array.
     */
    crc32(bytes) {
        let crc = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) {
            crc = this.crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    /**
     * Adds a UTF-8 text file (HTML, JS, CSS, SVG, JSON) to the archive.
     * @param {string} path Relative path inside the ZIP archive.
     * @param {string} text UTF-8 file contents.
     */
    addText(path, text) {
        this.entries.push({path, bytes: this.encoder.encode(text)});
    }

    /**
     * Adds a formatted JSON file to the archive.
     */
    addJson(path, data) {
        const text = `${JSON.stringify(data, null, 4)}\n`;
        this.entries.push({path, bytes: this.encoder.encode(text)});
    }

    /**
     * Adds binary bytes, an ArrayBuffer, or a Blob to the archive.
     */
    async addBinary(path, source) {
        let bytes;
        if (source instanceof Uint8Array) {
            bytes = source;
        } else if (source instanceof ArrayBuffer) {
            bytes = new Uint8Array(source);
        } else if (source instanceof Blob) {
            bytes = new Uint8Array(await source.arrayBuffer());
        } else {
            throw new Error(`Ungültiger Binärinhalt für ${path}`);
        }
        this.entries.push({path, bytes});
    }

    /**
     * Compresses raw bytes with raw DEFLATE when supported by the browser.
     */
    async compress(bytes) {
        if (typeof CompressionStream === 'undefined' || bytes.length < 128) {
            return {method: 0, compressed: bytes};
        }
        try {
            const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
            const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
            if (compressed.length < bytes.length) {
                return {method: 8, compressed};
            }
        } catch {
            // Fall back to uncompressed STORE method.
        }
        return {method: 0, compressed: bytes};
    }

    /**
     * Builds the final ZIP archive Blob with local headers, central directory, and EOCD record.
     */
    async toBlob() {
        const chunks = [];
        const centralRecords = [];
        let offset = 0;

        for (const {path, bytes} of this.entries) {
            const nameBytes = this.encoder.encode(path);
            const crc = this.crc32(bytes);
            const {method, compressed} = await this.compress(bytes);

            const localHeader = new ArrayBuffer(30 + nameBytes.length);
            const localView = new DataView(localHeader);
            localView.setUint32(0, 0x04034b50, true);
            localView.setUint16(4, 20, true);
            localView.setUint16(6, 0x0800, true);
            localView.setUint16(8, method, true);
            localView.setUint16(10, 0, true);
            localView.setUint16(12, 0x0021, true);
            localView.setUint32(14, crc, true);
            localView.setUint32(18, compressed.length, true);
            localView.setUint32(22, bytes.length, true);
            localView.setUint16(26, nameBytes.length, true);
            localView.setUint16(28, 0, true);
            new Uint8Array(localHeader, 30).set(nameBytes);

            const centralHeader = new ArrayBuffer(46 + nameBytes.length);
            const centralView = new DataView(centralHeader);
            centralView.setUint32(0, 0x02014b50, true);
            centralView.setUint16(4, 20, true);
            centralView.setUint16(6, 20, true);
            centralView.setUint16(8, 0x0800, true);
            centralView.setUint16(10, method, true);
            centralView.setUint16(12, 0, true);
            centralView.setUint16(14, 0x0021, true);
            centralView.setUint32(16, crc, true);
            centralView.setUint32(20, compressed.length, true);
            centralView.setUint32(24, bytes.length, true);
            centralView.setUint16(28, nameBytes.length, true);
            centralView.setUint16(30, 0, true);
            centralView.setUint16(32, 0, true);
            centralView.setUint16(34, 0, true);
            centralView.setUint16(36, 0, true);
            centralView.setUint32(38, 0, true);
            centralView.setUint32(42, offset, true);
            new Uint8Array(centralHeader, 46).set(nameBytes);

            chunks.push(localHeader, compressed);
            centralRecords.push(centralHeader);
            offset += localHeader.byteLength + compressed.length;
        }

        const centralSize = centralRecords.reduce((sum, item) => sum + item.byteLength, 0);
        const endRecord = new ArrayBuffer(22);
        const endView = new DataView(endRecord);
        endView.setUint32(0, 0x06054b50, true);
        endView.setUint16(4, 0, true);
        endView.setUint16(6, 0, true);
        endView.setUint16(8, centralRecords.length, true);
        endView.setUint16(10, centralRecords.length, true);
        endView.setUint32(12, centralSize, true);
        endView.setUint32(16, offset, true);
        endView.setUint16(20, 0, true);

        return new Blob([...chunks, ...centralRecords, endRecord], {type: 'application/zip'});
    }

}
