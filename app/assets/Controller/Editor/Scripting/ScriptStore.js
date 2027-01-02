import {SCRIPT_FORMAT, SCRIPT_TEMPLATES, SCRIPT_VERSION} from '../Data/Constants.js';

/**
 * Stores and mutates JavaScript gameplay scripts attached to the active scene or specific 3D objects.
 * Persists into `Scenes/scripts.json`, temporary localStorage snapshots, multi-scene projects, and
 * undo/redo history.
 */
export class ScriptStore {

    constructor() {
        this.reset();
    }

    /**
     * Resets the store to an empty scene script list (no scripts active until the user adds one).
     */
    reset() {
        this.scripts = [];
        this.activeScriptId = null;
    }

    /**
     * Creates a normalized script record.
     * @param {object} [input] Partial script fields.
     * @returns {object}
     */
    createScriptRecord(input = {}) {
        const id = typeof input.id === 'string' && input.id.trim()
            ? input.id.trim()
            : `scr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const name = typeof input.name === 'string' && input.name.trim()
            ? input.name.trim()
            : 'Szene-Logik';
        const enabled = input.enabled !== false;
        const targetType = input.targetType === 'object' ? 'object' : 'scene';
        const targetId = targetType === 'object' && typeof input.targetId === 'string'
            ? input.targetId
            : '';
        const targetLabel = targetType === 'object' && typeof input.targetLabel === 'string' && input.targetLabel.trim()
            ? input.targetLabel.trim()
            : 'Aktive Szene';
        const code = typeof input.code === 'string'
            ? input.code
            : (SCRIPT_TEMPLATES[0]?.code ?? '');
        return {id, name, enabled, targetType, targetId, targetLabel, code};
    }

    /**
     * Returns whether at least one script exists in the store.
     * @returns {boolean}
     */
    hasScripts() {
        return this.scripts.length > 0;
    }

    /**
     * Returns whether at least one enabled script with non-empty code exists.
     * @returns {boolean}
     */
    hasRunnableScripts() {
        return this.scripts.some((script) => script.enabled && script.code.trim().length > 0);
    }

    /**
     * Lists all scripts in order.
     * @returns {Array<object>}
     */
    listScripts() {
        return this.scripts;
    }

    /**
     * Finds a script by ID.
     * @param {string | null | undefined} scriptId Target script ID.
     * @returns {object | null}
     */
    getScript(scriptId) {
        if (!scriptId) {
            return null;
        }
        return this.scripts.find((script) => script.id === scriptId) ?? null;
    }

    /**
     * Returns the currently selected script in the editor, if any.
     * @returns {object | null}
     */
    getActiveScript() {
        return this.getScript(this.activeScriptId) ?? this.scripts[0] ?? null;
    }

    /**
     * Selects a script as active.
     * @param {string} scriptId Target script ID.
     * @returns {object | null}
     */
    setActiveScript(scriptId) {
        const match = this.getScript(scriptId);
        if (!match) {
            return null;
        }
        this.activeScriptId = match.id;
        return match;
    }

    /**
     * Adds a new script (optionally seeded from a named template ID) and selects it.
     * @param {object} [options] Optional name, templateId, targetType, targetId, targetLabel, code.
     * @returns {object}
     */
    addScript(options = {}) {
        const template = options.templateId
            ? SCRIPT_TEMPLATES.find((entry) => entry.id === options.templateId)
            : SCRIPT_TEMPLATES[0];
        const defaultName = options.name?.trim()
            || (this.scripts.length === 0 ? 'Szene-Logik' : `Skript ${this.scripts.length + 1}`);
        const record = this.createScriptRecord({
            name: defaultName,
            enabled: options.enabled !== false,
            targetType: options.targetType ?? 'scene',
            targetId: options.targetId ?? '',
            targetLabel: options.targetLabel ?? 'Aktive Szene',
            code: typeof options.code === 'string' ? options.code : (template?.code ?? '')
        });
        this.scripts.push(record);
        this.activeScriptId = record.id;
        return record;
    }

    /**
     * Updates properties on an existing script.
     * @param {string} scriptId Target script ID.
     * @param {object} patch Partial script fields.
     * @returns {object | null}
     */
    updateScript(scriptId, patch = {}) {
        const script = this.getScript(scriptId);
        if (!script) {
            return null;
        }
        if (typeof patch.name === 'string' && patch.name.trim()) {
            script.name = patch.name.trim();
        }
        if (typeof patch.enabled === 'boolean') {
            script.enabled = patch.enabled;
        }
        if (patch.targetType === 'scene' || patch.targetType === 'object') {
            script.targetType = patch.targetType;
            script.targetId = patch.targetType === 'object' ? String(patch.targetId ?? '') : '';
            script.targetLabel = patch.targetType === 'object'
                ? (String(patch.targetLabel ?? '').trim() || script.targetId || 'Objekt')
                : 'Aktive Szene';
        }
        if (typeof patch.code === 'string') {
            script.code = patch.code;
        }
        return script;
    }

    /**
     * Removes a script by ID.
     * @param {string} scriptId Target script ID.
     * @returns {boolean}
     */
    removeScript(scriptId) {
        const index = this.scripts.findIndex((script) => script.id === scriptId);
        if (index === -1) {
            return false;
        }
        this.scripts.splice(index, 1);
        if (this.activeScriptId === scriptId) {
            this.activeScriptId = this.scripts[Math.max(0, index - 1)]?.id ?? null;
        }
        return true;
    }

    /**
     * Serializes the scripts store to `Scenes/scripts.json` format.
     * @returns {object}
     */
    toDocument() {
        return {
            format: SCRIPT_FORMAT,
            version: SCRIPT_VERSION,
            activeScriptId: this.activeScriptId,
            scripts: this.scripts.map((script) => ({
                id: script.id,
                name: script.name,
                enabled: script.enabled,
                targetType: script.targetType,
                targetId: script.targetId,
                targetLabel: script.targetLabel,
                code: script.code
            }))
        };
    }

    /**
     * Loads and validates a serialized scripts document.
     * @param {object | null | undefined} document Serialized scripts payload.
     */
    loadFromDocument(document) {
        if (!document || typeof document !== 'object' || !Array.isArray(document.scripts)) {
            this.reset();
            return;
        }
        this.scripts = document.scripts
            .filter((entry) => entry && typeof entry === 'object')
            .map((entry) => this.createScriptRecord(entry));
        this.activeScriptId = this.scripts.some((script) => script.id === document.activeScriptId)
            ? document.activeScriptId
            : (this.scripts[0]?.id ?? null);
    }

}
