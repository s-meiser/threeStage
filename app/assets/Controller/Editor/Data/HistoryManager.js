import {HISTORY_LIMIT} from './Constants.js';

/**
 * Maintains a bounded undo/redo stack of serialized editor state snapshots.
 */
export class HistoryManager {
    /** @type {string[]} */
    entries = [];
    index = -1;

    /**
     * @param {number} [limit=HISTORY_LIMIT] Maximum number of history states retained.
     * @param {(() => void) | null} [onChange=null] Callback invoked whenever undo/redo availability changes.
     */
    constructor(limit = HISTORY_LIMIT, onChange = null) {
        this.limit = Math.max(2, limit);
        this.onChange = onChange;
    }

    /**
     * Whether an undo step is currently available.
     * @returns {boolean}
     */
    get canUndo() {
        return this.index > 0;
    }

    /**
     * Whether a redo step is currently available.
     * @returns {boolean}
     */
    get canRedo() {
        return this.index >= 0 && this.index < this.entries.length - 1;
    }

    /**
     * Replaces the entire history stack with a new baseline snapshot.
     * @param {object} snapshot Serializable editor snapshot.
     */
    reset(snapshot) {
        this.entries = [JSON.stringify(snapshot)];
        this.index = 0;
        this.onChange?.();
    }

    /**
     * Pushes a new snapshot if it differs from the active state, clearing any redo tail.
     * @param {object} snapshot Serializable editor snapshot.
     * @returns {boolean} True when a new history entry was added.
     */
    push(snapshot) {
        const serialized = JSON.stringify(snapshot);
        if (this.index >= 0 && this.entries[this.index] === serialized) {
            return false;
        }
        if (this.index < this.entries.length - 1) {
            this.entries.length = this.index + 1;
        }
        this.entries.push(serialized);
        if (this.entries.length > this.limit) {
            this.entries.shift();
        }
        this.index = this.entries.length - 1;
        this.onChange?.();
        return true;
    }

    /**
     * Steps backward one snapshot and returns the parsed state, or null when at the beginning.
     * @returns {object | null}
     */
    undo() {
        if (!this.canUndo) {
            return null;
        }
        this.index -= 1;
        this.onChange?.();
        return JSON.parse(this.entries[this.index]);
    }

    /**
     * Steps forward one snapshot and returns the parsed state, or null when at the latest entry.
     * @returns {object | null}
     */
    redo() {
        if (!this.canRedo) {
            return null;
        }
        this.index += 1;
        this.onChange?.();
        return JSON.parse(this.entries[this.index]);
    }
}
