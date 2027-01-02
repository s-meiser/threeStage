import {DOCUMENT_VERSION, MULTI_SCENE_PROJECT_FORMAT} from './Constants.js';

/**
 * Manages a ThreeStage multi-scene game/app project (`threestage-project`),
 * tracking project metadata, start scene selection, active scene, and per-scene snapshots.
 */
export class ProjectWorkspace {
    id = 'neues-projekt';
    name = 'Neues Projekt';
    startSceneId = 'hauptszene';
    activeSceneId = 'hauptszene';
    /** @type {{slug: string, name?: string, scenesFile?: string, entryModule?: string, entryModuleUrl?: string | null, assetsDir?: string} | null} */
    bridge = null;
    /** @type {Array<{id: string, name: string, templateId: string, terrainType: string, snapshot: object | null}>} */
    scenes = [];

    constructor() {
        this.reset();
    }

    /**
     * Converts a human-readable label into a safe lowercase slug.
     * @param {string} value Raw label.
     * @param {string} [fallback='projekt'] Fallback slug if input has no ASCII alphanumerics.
     * @returns {string}
     */
    slugify(value, fallback = 'projekt') {
        const cleaned = String(value ?? '')
            .trim()
            .toLowerCase()
            .replace(/ä/g, 'ae')
            .replace(/ö/g, 'oe')
            .replace(/ü/g, 'ue')
            .replace(/ß/g, 'ss')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        return cleaned || fallback;
    }

    /**
     * Generates a unique scene ID slug within the current project.
     * @param {string} baseName Desired scene name.
     * @returns {string}
     */
    createUniqueSceneId(baseName) {
        const base = this.slugify(baseName, 'szene');
        const existing = new Set(this.scenes.map((scene) => scene.id));
        if (!existing.has(base)) {
            return base;
        }
        let counter = 2;
        while (existing.has(`${base}-${counter}`)) {
            counter += 1;
        }
        return `${base}-${counter}`;
    }

    /**
     * Initializes a clean single-scene project.
     * @param {object} [options] Initial project and scene metadata.
     * @param {string} [options.name='Neues Projekt'] Project display name.
     * @param {string} [options.templateId='empty'] Initial template ID.
     * @param {string} [options.sceneName='Hauptszene'] Initial scene display name.
     * @param {string} [options.terrainType='flat'] Initial terrain type.
     */
    reset({
        name = 'Neues Projekt',
        templateId = 'empty',
        sceneName = 'Hauptszene',
        terrainType = 'flat'
    } = {}) {
        this.name = String(name).trim() || 'Neues Projekt';
        this.id = this.slugify(this.name, 'neues-projekt');
        const sceneId = this.slugify(sceneName, 'hauptszene');
        this.scenes = [{
            id: sceneId,
            name: String(sceneName).trim() || 'Hauptszene',
            templateId,
            terrainType,
            snapshot: null
        }];
        this.startSceneId = sceneId;
        this.activeSceneId = sceneId;
        this.bridge = null;
    }

    /**
     * Links this workspace to a local Project Bridge folder.
     * @param {{slug: string, name?: string, scenesFile?: string, entryModule?: string, entryModuleUrl?: string | null, assetsDir?: string} | null} meta Bridge metadata.
     */
    setBridge(meta) {
        this.bridge = meta && typeof meta === 'object' && meta.slug
            ? {
                slug: String(meta.slug),
                name: String(meta.name || meta.slug),
                scenesFile: String(meta.scenesFile || 'scenes/project.json'),
                entryModule: String(meta.entryModule || 'src/main.js'),
                entryModuleUrl: meta.entryModuleUrl ? String(meta.entryModuleUrl) : null,
                assetsDir: String(meta.assetsDir || 'assets')
            }
            : null;
    }

    /**
     * Disconnects any active external Project Bridge link.
     */
    clearBridge() {
        this.bridge = null;
    }

    /**
     * Checks whether a parsed JSON document is a multi-scene `threestage-project`.
     * @param {unknown} doc Candidate document.
     * @returns {boolean}
     */
    static isMultiSceneDocument(doc) {
        return Boolean(
            doc
            && typeof doc === 'object'
            && !Array.isArray(doc)
            && doc.format === MULTI_SCENE_PROJECT_FORMAT
            && Array.isArray(doc.scenes)
            && doc.scenes.length > 0
        );
    }

    /**
     * Restores project metadata and scene list from a multi-scene project document,
     * or wraps a legacy single-scene document transparently as a 1-scene project.
     * @param {object} doc Parsed project document.
     * @returns {{id: string, name: string, templateId: string, terrainType: string, snapshot: object | null}}
     */
    loadFromDocument(doc) {
        if (ProjectWorkspace.isMultiSceneDocument(doc)) {
            this.name = typeof doc.name === 'string' && doc.name.trim() ? doc.name.trim() : 'Projekt';
            this.id = typeof doc.id === 'string' && doc.id.trim() ? doc.id.trim() : this.slugify(this.name);
            this.scenes = doc.scenes.map((entry, index) => {
                const name = typeof entry?.name === 'string' && entry.name.trim()
                    ? entry.name.trim()
                    : `Szene ${index + 1}`;
                const id = typeof entry?.id === 'string' && entry.id.trim()
                    ? entry.id.trim()
                    : this.slugify(name, `szene-${index + 1}`);
                return {
                    id,
                    name,
                    templateId: typeof entry?.templateId === 'string' && entry.templateId ? entry.templateId : 'empty',
                    terrainType: typeof entry?.terrainType === 'string' ? entry.terrainType : 'flat',
                    snapshot: entry?.snapshot ?? null
                };
            });
            const hasStart = this.scenes.some((s) => s.id === doc.startSceneId);
            const hasActive = this.scenes.some((s) => s.id === doc.activeSceneId);
            this.startSceneId = hasStart ? doc.startSceneId : this.scenes[0].id;
            this.activeSceneId = hasActive ? doc.activeSceneId : this.startSceneId;
            this.setBridge(doc.bridge ?? null);
            return this.getActiveScene();
        }

        // Backward compatibility: wrap legacy single-scene save into a 1-scene project.
        const templateId = typeof doc?.templateId === 'string' && doc.templateId ? doc.templateId : 'empty';
        const terrainType = doc?.world?.terrain === null ? 'none' : (templateId === 'waldweg' ? 'waldweg' : 'flat');
        this.reset({
            name: 'Mein Projekt',
            templateId,
            sceneName: 'Hauptszene',
            terrainType
        });
        this.scenes[0].snapshot = doc ?? null;
        return this.scenes[0];
    }

    /**
     * Returns all scenes in project display order.
     * @returns {Array<{id: string, name: string, templateId: string, terrainType: string, snapshot: object | null}>}
     */
    listScenes() {
        return [...this.scenes];
    }

    /**
     * Returns a scene entry by ID.
     * @param {string} sceneId Scene identifier.
     * @returns {{id: string, name: string, templateId: string, terrainType: string, snapshot: object | null} | null}
     */
    getScene(sceneId) {
        return this.scenes.find((scene) => scene.id === sceneId) ?? null;
    }

    /**
     * Returns the currently active scene entry.
     * @returns {{id: string, name: string, templateId: string, terrainType: string, snapshot: object | null}}
     */
    getActiveScene() {
        return this.getScene(this.activeSceneId) ?? this.scenes[0];
    }

    /**
     * Updates the project display name and slug ID.
     * @param {string} name New project name.
     */
    setProjectName(name) {
        const trimmed = String(name ?? '').trim();
        if (!trimmed) {
            return;
        }
        this.name = trimmed;
        this.id = this.slugify(trimmed, 'projekt');
    }

    /**
     * Marks a scene as the project's start scene for the standalone runtime player.
     * @param {string} sceneId Target scene ID.
     */
    setStartScene(sceneId) {
        if (this.getScene(sceneId)) {
            this.startSceneId = sceneId;
        }
    }

    /**
     * Switches the active scene pointer (caller handles hydrating the 3D scene).
     * @param {string} sceneId Target scene ID.
     * @returns {{id: string, name: string, templateId: string, terrainType: string, snapshot: object | null} | null}
     */
    setActiveSceneId(sceneId) {
        const target = this.getScene(sceneId);
        if (!target) {
            return null;
        }
        this.activeSceneId = target.id;
        return target;
    }

    /**
     * Stores the latest serialized scene snapshot on the given scene entry.
     * @param {string} sceneId Scene identifier.
     * @param {object} snapshot Full single-scene snapshot document.
     * @param {{templateId?: string, terrainType?: string}} [meta] Optional scene metadata update.
     */
    updateSceneSnapshot(sceneId, snapshot, meta = {}) {
        const entry = this.getScene(sceneId);
        if (!entry) {
            return;
        }
        entry.snapshot = snapshot;
        if (meta.templateId) {
            entry.templateId = meta.templateId;
        }
        if (meta.terrainType) {
            entry.terrainType = meta.terrainType;
        }
    }

    /**
     * Adds a new scene to the project and returns its created entry.
     * @param {object} options Scene creation options.
     * @param {string} [options.name] Human-readable scene title.
     * @param {string} [options.templateId='empty'] Base template ID ('space', 'empty', 'waldweg', ...).
     * @param {string} [options.terrainType] Explicit terrain type override.
     * @param {object | null} [options.snapshot=null] Optional pre-populated snapshot.
     * @returns {{id: string, name: string, templateId: string, terrainType: string, snapshot: object | null}}
     */
    addScene({name, templateId = 'empty', terrainType, snapshot = null} = {}) {
        const label = String(name ?? '').trim() || `Szene ${this.scenes.length + 1}`;
        const id = this.createUniqueSceneId(label);
        const resolvedTerrain = terrainType ?? (templateId === 'space' ? 'none' : (templateId === 'waldweg' ? 'waldweg' : 'flat'));
        const entry = {
            id,
            name: label,
            templateId,
            terrainType: resolvedTerrain,
            snapshot
        };
        this.scenes.push(entry);
        return entry;
    }

    /**
     * Renames an existing scene while preserving its stable ID.
     * @param {string} sceneId Scene identifier.
     * @param {string} nextName New scene title.
     * @returns {boolean}
     */
    renameScene(sceneId, nextName) {
        const entry = this.getScene(sceneId);
        const trimmed = String(nextName ?? '').trim();
        if (!entry || !trimmed) {
            return false;
        }
        entry.name = trimmed;
        return true;
    }

    /**
     * Duplicates a scene entry (including a deep clone of its stored snapshot).
     * @param {string} sceneId Source scene identifier.
     * @returns {{id: string, name: string, templateId: string, terrainType: string, snapshot: object | null} | null}
     */
    duplicateScene(sceneId) {
        const source = this.getScene(sceneId);
        if (!source) {
            return null;
        }
        return this.addScene({
            name: `${source.name} (Kopie)`,
            templateId: source.templateId,
            terrainType: source.terrainType,
            snapshot: source.snapshot ? structuredClone(source.snapshot) : null
        });
    }

    /**
     * Removes a scene from the project while ensuring at least one scene always remains.
     * @param {string} sceneId Scene identifier to delete.
     * @returns {{removed: boolean, nextActiveSceneId: string}}
     */
    removeScene(sceneId) {
        if (this.scenes.length <= 1) {
            return {removed: false, nextActiveSceneId: this.activeSceneId};
        }
        const index = this.scenes.findIndex((scene) => scene.id === sceneId);
        if (index === -1) {
            return {removed: false, nextActiveSceneId: this.activeSceneId};
        }
        this.scenes.splice(index, 1);
        if (this.startSceneId === sceneId) {
            this.startSceneId = this.scenes[0].id;
        }
        if (this.activeSceneId === sceneId) {
            this.activeSceneId = this.scenes[Math.max(0, index - 1)].id;
        }
        return {removed: true, nextActiveSceneId: this.activeSceneId};
    }

    /**
     * Serializes the entire multi-scene project for localStorage, JSON download, or runtime packaging.
     * @returns {object}
     */
    toDocument() {
        return {
            format: MULTI_SCENE_PROJECT_FORMAT,
            version: DOCUMENT_VERSION,
            id: this.id,
            name: this.name,
            startSceneId: this.startSceneId,
            activeSceneId: this.activeSceneId,
            ...(this.bridge ? {bridge: {...this.bridge}} : {}),
            scenes: this.scenes.map((scene) => ({
                id: scene.id,
                name: scene.name,
                templateId: scene.templateId,
                terrainType: scene.terrainType,
                snapshot: scene.snapshot
            }))
        };
    }

}
