/**
 * Client for the local ThreeStage Project Bridge (`/editor/bridge/projects/*`).
 * Discovers, initializes, loads, and persists external game project folders (e.g. `nova-celestial`)
 * so scenes live directly under `<project>/scenes/project.json` while ES6 game code and AI live
 * under `<project>/src/`.
 */
export class ProjectBridgeClient {

    /**
     * Lists all discoverable project directories from the Symfony Bridge endpoint.
     * @param {AbortSignal} [signal] Optional abort signal.
     * @returns {Promise<{available: boolean, projects: Array<object>, message?: string}>}
     */
    async listProjects(signal = undefined) {
        const response = await fetch('/editor/bridge/projects', {
            cache: 'no-store',
            signal
        });
        if (!response.ok) {
            return {available: false, projects: [], message: `Bridge-Status HTTP ${response.status}`};
        }
        return response.json();
    }

    /**
     * Initializes or links a local folder as a ThreeStage Bridge project (creating manifest & starter `src/main.js` if missing).
     * @param {string} slug Folder slug inside the projects root.
     * @param {{name?: string}} [options] Optional display name.
     * @param {AbortSignal} [signal] Optional abort signal.
     * @returns {Promise<{slug: string, manifest: object, hasScenes: boolean, entryModuleUrl: string}>}
     */
    async initProject(slug, options = {}, signal = undefined) {
        const response = await fetch(`/editor/bridge/projects/${encodeURIComponent(slug)}/init`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(options),
            signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || `Bridge-Projekt konnte nicht initialisiert werden (HTTP ${response.status}).`);
        }
        return data;
    }

    /**
     * Loads a Bridge project's manifest, scenes document (`scenes/project.json`), and bundleable file list.
     * @param {string} slug Folder slug.
     * @param {AbortSignal} [signal] Optional abort signal.
     * @returns {Promise<{slug: string, manifest: object, document: object | null, hasEntryModule: boolean, entryModuleUrl: string | null, bundleFiles: string[]}>}
     */
    async loadProject(slug, signal = undefined) {
        const response = await fetch(`/editor/bridge/projects/${encodeURIComponent(slug)}/project`, {
            cache: 'no-store',
            signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || `Bridge-Projekt konnte nicht geladen werden (HTTP ${response.status}).`);
        }
        return data;
    }

    /**
     * Writes the full ThreeStage multi-scene project document into `<project>/scenes/project.json`.
     * @param {string} slug Folder slug.
     * @param {object} document Serialized ProjectWorkspace document.
     * @param {AbortSignal} [signal] Optional abort signal.
     * @returns {Promise<{saved: boolean, slug: string, path: string, bytes: number}>}
     */
    async saveProject(slug, document, signal = undefined) {
        const response = await fetch(`/editor/bridge/projects/${encodeURIComponent(slug)}/project`, {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(document),
            signal
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || `Speichern ins Bridge-Projekt fehlgeschlagen (HTTP ${response.status}).`);
        }
        return data;
    }

    /**
     * Builds the HTTP file URL for an asset or ES6 module inside a linked Bridge project.
     * @param {string} slug Folder slug.
     * @param {string} relativePath Relative file path (e.g. `src/main.js`).
     * @returns {string}
     */
    static buildFileUrl(slug, relativePath) {
        const encoded = String(relativePath || '')
            .replace(/^\/+/, '')
            .split('/')
            .map((segment) => encodeURIComponent(segment))
            .join('/');
        return `/editor/bridge/projects/${encodeURIComponent(slug)}/files/${encoded}`;
    }

}
