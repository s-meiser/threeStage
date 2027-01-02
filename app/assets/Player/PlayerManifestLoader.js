import {MULTI_SCENE_PROJECT_FORMAT, TEMP_PROJECT_STORAGE_KEY} from '../Controller/Editor/Data/Constants.js';
import {TemplateRegistry} from '../Controller/Editor/Templates/TemplateRegistry.js';

/**
 * Resolves ThreeStage runtime sources (multi-scene project.json, single-scene template.json,
 * built-in template IDs, or temporary editor localStorage saves) into a normalized descriptor.
 */
export class PlayerManifestLoader {

    constructor() {
        this.registry = new TemplateRegistry();
    }

    /**
     * Fetches and parses a JSON manifest from a resolved URL.
     * @param {string} url Target URL.
     * @param {AbortSignal} signal Cancellation signal.
     * @returns {Promise<object>}
     */
    async fetchJson(url, signal) {
        const response = await fetch(url, {signal});
        if (!response.ok) {
            throw new Error(`ThreeStage-Manifest konnte nicht geladen werden (${response.status}): ${url}`);
        }
        return response.json();
    }

    /**
     * Resolves a source string (template ID, template.json URL, or project.json URL) into a
     * normalized project descriptor with one or more loadable scenes.
     * @param {string} src Manifest URL or built-in template ID ('space', 'waldweg', 'empty').
     * @param {AbortSignal} signal Cancellation signal.
     * @returns {Promise<{
     *   kind: 'project' | 'single',
     *   id: string,
     *   name: string,
     *   startSceneId: string,
     *   scenes: Array<{id: string, name: string, templateUrl: string, terrainType: string}>
     * }>}
     */
    async resolveSource(src, signal) {
        const trimmed = String(src ?? '').trim();
        if (!trimmed) {
            throw new Error('Keine ThreeStage-Quelle (src) angegeben.');
        }

        const knownTemplate = this.registry.get(trimmed);
        const rawUrl = knownTemplate ? this.registry.resolveManifestUrl(knownTemplate.id).href : trimmed;
        const resolvedUrl = new URL(rawUrl, window.location.href).href;
        const manifest = await this.fetchJson(resolvedUrl, signal);

        if (manifest?.format === MULTI_SCENE_PROJECT_FORMAT && Array.isArray(manifest.scenes) && manifest.scenes.length > 0) {
            const scenes = manifest.scenes.map((sceneEntry, index) => {
                const id = String(sceneEntry.id || `scene-${index + 1}`);
                const templatePath = sceneEntry.template || `Scenes/${id}/template.json`;
                return {
                    id,
                    name: String(sceneEntry.name || id),
                    templateUrl: new URL(templatePath, resolvedUrl).href,
                    terrainType: String(sceneEntry.terrainType || 'flat')
                };
            });
            const startSceneId = scenes.some((scene) => scene.id === manifest.startSceneId)
                ? manifest.startSceneId
                : scenes[0].id;
            const bridge = manifest.bridge && typeof manifest.bridge === 'object' && manifest.bridge.entryModule
                ? {
                    ...manifest.bridge,
                    entryModuleUrl: new URL(manifest.bridge.entryModule, resolvedUrl).href
                }
                : null;
            return {
                kind: 'project',
                id: String(manifest.id || 'threestage-project'),
                name: String(manifest.name || 'ThreeStage-Projekt'),
                startSceneId,
                ...(bridge ? {bridge} : {}),
                scenes
            };
        }

        const id = String(manifest?.id || knownTemplate?.id || 'scene');
        const name = String(manifest?.name || knownTemplate?.label || 'Szene');
        return {
            kind: 'single',
            id,
            name,
            startSceneId: id,
            scenes: [{
                id,
                name,
                templateUrl: resolvedUrl,
                terrainType: String(manifest?.terrainType || 'flat')
            }]
        };
    }

    /**
     * Reads a temporary project saved by the ThreeStage Editor in localStorage (`scene-editor:temp-project`)
     * for instant in-browser live preview without exporting a ZIP first.
     * @returns {{
     *   kind: 'temp',
     *   id: string,
     *   name: string,
     *   startSceneId: string,
     *   scenes: Array<{id: string, name: string, templateId: string, terrainType: string, snapshot: object}>
     * } | null}
     */
    readTempProject() {
        let raw = null;
        try {
            raw = window.localStorage.getItem(TEMP_PROJECT_STORAGE_KEY);
        } catch {
            return null;
        }
        if (!raw) {
            return null;
        }
        let parsed = null;
        try {
            parsed = JSON.parse(raw);
        } catch {
            return null;
        }
        return this.parseProjectDocument(parsed);
    }

    /**
     * Normalizes an in-memory or localStorage-parsed editor project document (single- or multi-scene)
     * into a runnable runtime descriptor.
     * @param {unknown} parsed Candidate editor project payload.
     * @returns {{
     *   kind: 'temp',
     *   id: string,
     *   name: string,
     *   startSceneId: string,
     *   scenes: Array<{id: string, name: string, templateId: string, terrainType: string, snapshot: object}>
     * } | null}
     */
    parseProjectDocument(parsed) {
        if (!parsed || typeof parsed !== 'object') {
            return null;
        }

        if (parsed.format === MULTI_SCENE_PROJECT_FORMAT && Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
            const scenes = parsed.scenes.map((entry, index) => ({
                id: String(entry.id || `scene-${index + 1}`),
                name: String(entry.name || `Szene ${index + 1}`),
                templateId: String(entry.templateId || 'empty'),
                terrainType: String(entry.terrainType || 'flat'),
                snapshot: entry.snapshot ?? null
            }));
            const startSceneId = scenes.some((scene) => scene.id === parsed.activeSceneId)
                ? parsed.activeSceneId
                : (scenes.some((scene) => scene.id === parsed.startSceneId) ? parsed.startSceneId : scenes[0].id);
            const bridge = parsed.bridge && typeof parsed.bridge === 'object' && parsed.bridge.slug
                ? {
                    ...parsed.bridge,
                    entryModuleUrl: parsed.bridge.entryModuleUrl
                        || `/editor/bridge/projects/${encodeURIComponent(parsed.bridge.slug)}/files/${String(parsed.bridge.entryModule || 'src/main.js').replace(/^\/+/, '')}`
                }
                : null;
            return {
                kind: 'temp',
                id: String(parsed.id || 'temp-project'),
                name: String(parsed.name || 'Gespeichertes Projekt'),
                startSceneId,
                ...(bridge ? {bridge} : {}),
                scenes
            };
        }

        return {
            kind: 'temp',
            id: 'temp-project',
            name: 'Temporäres Projekt',
            startSceneId: 'main',
            scenes: [{
                id: 'main',
                name: 'Hauptszene',
                templateId: String(parsed.templateId || 'empty'),
                terrainType: String(parsed.terrainType || 'flat'),
                snapshot: parsed
            }]
        };
    }

}
