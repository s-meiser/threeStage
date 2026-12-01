import {CameraDocument} from '../Data/CameraDocument.js';
import {DOCUMENT_VERSION} from '../Data/Constants.js';

export class ProjectFiles {

    constructor() {
        this.cameraDocument = new CameraDocument();
    }

    /**
     * Reads a file string as JSON and reports syntax errors in German.
     */
    parseJson(source) {
        try {
            return JSON.parse(source);
        } catch {
            throw new Error('Die Datei enthält ungültiges JSON.');
        }
    }

    /**
     * Validates a camera-only file written by an earlier editor version.
     */
    readLegacyCamera(document, scene) {
        if (document.version !== DOCUMENT_VERSION) {
            throw new Error('Dieses Einstellungsformat wird nicht unterstützt.');
        }
        if (document.scene !== scene) {
            throw new Error('Die Einstellungen gehören zu einer anderen Szene.');
        }
        return this.cameraDocument.validateCamera(document.camera);
    }

    /**
     * Downloads a compact JSON document.
     */
    downloadJson(data, fileName) {
        this.downloadBlob(new Blob([JSON.stringify(data), '\n'], {type: 'application/json'}), fileName);
    }

    /**
     * Downloads generated data through a temporary browser URL.
     */
    downloadBlob(file, fileName) {
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

}
