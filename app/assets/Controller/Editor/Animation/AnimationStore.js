import {
    ANIMATION_EASING_MODES,
    ANIMATION_FORMAT,
    ANIMATION_VERSION
} from '../Data/Constants.js';

/**
 * Stores and mutates keyframe animation clips, tracks, and keyframes for a single ThreeStage scene.
 * Designed for serialization into `Scenes/animation.json`, project snapshots, undo/redo history,
 * and direct playback inside both the Editor Animation workspace and the standalone Runtime-Player.
 */
export class AnimationStore {

    constructor() {
        this.reset();
    }

    /**
     * Resets the store to a single clean default animation clip.
     */
    reset() {
        this.clips = [this.createClipRecord({
            id: 'main',
            name: 'Hauptanimation',
            duration: 10,
            fps: 30,
            loop: true,
            autoplay: true
        })];
        this.activeClipId = 'main';
    }

    /**
     * Creates a normalized animation clip record.
     * @param {object} [input] Optional partial clip properties.
     * @returns {object}
     */
    createClipRecord(input = {}) {
        const id = typeof input.id === 'string' && input.id.trim()
            ? input.id.trim()
            : `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const name = typeof input.name === 'string' && input.name.trim()
            ? input.name.trim()
            : 'Animation';
        const duration = this.clampDuration(input.duration ?? 10);
        const fps = this.normalizeFps(input.fps ?? 30);
        const loop = input.loop !== false;
        const autoplay = input.autoplay !== false;
        const tracks = Array.isArray(input.tracks)
            ? input.tracks.map((track) => this.normalizeTrack(track)).filter(Boolean)
            : [];
        return {id, name, duration, fps, loop, autoplay, tracks};
    }

    /**
     * Normalizes a single track definition and sorts its keyframes chronologically.
     * @param {object} input Raw track payload.
     * @returns {object | null}
     */
    normalizeTrack(input) {
        if (!input || typeof input !== 'object') {
            return null;
        }
        const targetType = ['object', 'camera', 'light', 'wind'].includes(input.targetType)
            ? input.targetType
            : null;
        const property = typeof input.property === 'string' ? input.property.trim() : '';
        if (!targetType || !property) {
            return null;
        }
        const targetId = typeof input.targetId === 'string' ? input.targetId : '';
        const targetLabel = typeof input.targetLabel === 'string' && input.targetLabel.trim()
            ? input.targetLabel.trim()
            : (targetId || targetType);
        const id = typeof input.id === 'string' && input.id.trim()
            ? input.id.trim()
            : `trk-${targetType}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const enabled = input.enabled !== false;
        const keyframes = Array.isArray(input.keyframes)
            ? input.keyframes.map((kf) => this.normalizeKeyframe(kf, property)).filter(Boolean)
            : [];
        keyframes.sort((a, b) => a.time - b.time);
        return {id, targetType, targetId, targetLabel, property, enabled, keyframes};
    }

    /**
     * Normalizes a keyframe object according to its property value type.
     * @param {object} input Raw keyframe data.
     * @param {string} property Track property name.
     * @returns {object | null}
     */
    normalizeKeyframe(input, property) {
        if (!input || typeof input !== 'object') {
            return null;
        }
        const time = this.roundTime(Math.max(0, Number(input.time) || 0));
        const id = typeof input.id === 'string' && input.id.trim()
            ? input.id.trim()
            : `kf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const easing = ANIMATION_EASING_MODES.includes(input.easing)
            ? input.easing
            : (property === 'visible' ? 'step' : 'easeInOut');
        const value = this.normalizeValue(property, input.value);
        const bezier = this.normalizeBezier(input.bezier);
        return {id, time, value, easing, bezier};
    }

    /**
     * Normalizes a property value (3D vector, scalar number, or boolean).
     * @param {string} property Track property key.
     * @param {unknown} value Raw value.
     * @returns {number[] | number | boolean}
     */
    normalizeValue(property, value) {
        if (property === 'visible') {
            return Boolean(value);
        }
        if (property === 'position' || property === 'rotation' || property === 'scale' || property === 'target') {
            const fallback = property === 'scale' ? [1, 1, 1] : [0, 0, 0];
            if (!Array.isArray(value) || value.length < 3) {
                return [...fallback];
            }
            return [
                this.roundNumber(value[0], fallback[0]),
                this.roundNumber(value[1], fallback[1]),
                this.roundNumber(value[2], fallback[2])
            ];
        }
        const num = Number(value);
        return Number.isFinite(num) ? Math.round(num * 10000) / 10000 : 0;
    }

    /**
     * Normalizes cubic-bezier control points `[x1, y1, x2, y2]`.
     * @param {unknown} bezier Raw control points.
     * @returns {[number, number, number, number]}
     */
    normalizeBezier(bezier) {
        if (!Array.isArray(bezier) || bezier.length < 4) {
            return [0.42, 0, 0.58, 1];
        }
        const x1 = Math.max(0, Math.min(1, this.roundNumber(bezier[0], 0.42)));
        const y1 = Math.max(-1.5, Math.min(2.5, this.roundNumber(bezier[1], 0)));
        const x2 = Math.max(0, Math.min(1, this.roundNumber(bezier[2], 0.58)));
        const y2 = Math.max(-1.5, Math.min(2.5, this.roundNumber(bezier[3], 1)));
        return [x1, y1, x2, y2];
    }

    /**
     * Rounds a numeric input safely with fallback.
     * @param {unknown} value Candidate number.
     * @param {number} fallback Default value.
     * @returns {number}
     */
    roundNumber(value, fallback = 0) {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? Math.round(parsed * 10000) / 10000 : fallback;
    }

    /**
     * Rounds a timestamp in seconds to millisecond precision.
     * @param {number} seconds Time in seconds.
     * @returns {number}
     */
    roundTime(seconds) {
        return Math.max(0, Math.round((Number(seconds) || 0) * 1000) / 1000);
    }

    /**
     * Clamps clip duration into a safe positive range.
     * @param {unknown} duration Candidate duration in seconds.
     * @returns {number}
     */
    clampDuration(duration) {
        const parsed = Number(duration);
        if (!Number.isFinite(parsed)) {
            return 10;
        }
        return Math.max(0.5, Math.min(600, Math.round(parsed * 100) / 100));
    }

    /**
     * Normalizes frame rate into supported timeline FPS presets.
     * @param {unknown} fps Candidate FPS value.
     * @returns {number}
     */
    normalizeFps(fps) {
        const parsed = Math.round(Number(fps) || 30);
        return Math.max(10, Math.min(120, parsed));
    }

    /**
     * Returns whether any clip in the store contains at least one track with keyframes.
     * @returns {boolean}
     */
    hasTracks() {
        return this.clips.some((clip) => clip.tracks.length > 0);
    }

    /**
     * Returns whether any clip contains at least one keyframe.
     * @returns {boolean}
     */
    hasKeyframes() {
        return this.clips.some((clip) => clip.tracks.some((track) => track.keyframes.length > 0));
    }

    /**
     * Lists all clips in order.
     * @returns {Array<object>}
     */
    listClips() {
        return this.clips;
    }

    /**
     * Returns a clip by ID or case-insensitive name.
     * @param {string} idOrName Clip identifier or display name.
     * @returns {object | null}
     */
    getClip(idOrName) {
        if (!idOrName) {
            return this.getActiveClip();
        }
        const needle = String(idOrName).trim().toLowerCase();
        return this.clips.find((clip) => clip.id === idOrName)
            ?? this.clips.find((clip) => clip.id.toLowerCase() === needle || clip.name.toLowerCase() === needle)
            ?? null;
    }

    /**
     * Returns the currently active clip.
     * @returns {object}
     */
    getActiveClip() {
        return this.clips.find((clip) => clip.id === this.activeClipId) ?? this.clips[0];
    }

    /**
     * Selects the active clip by ID.
     * @param {string} clipId Target clip identifier.
     * @returns {object | null}
     */
    setActiveClip(clipId) {
        const match = this.clips.find((clip) => clip.id === clipId);
        if (!match) {
            return null;
        }
        this.activeClipId = match.id;
        return match;
    }

    /**
     * Adds a new animation clip and makes it active.
     * @param {string} [name] Display name for the new clip.
     * @returns {object}
     */
    addClip(name = '') {
        const baseName = name.trim() || `Animation ${this.clips.length + 1}`;
        const slug = baseName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '') || 'clip';
        let id = slug;
        let index = 2;
        while (this.clips.some((clip) => clip.id === id)) {
            id = `${slug}-${index++}`;
        }
        const clip = this.createClipRecord({
            id,
            name: baseName,
            duration: 10,
            fps: 30,
            loop: true,
            autoplay: this.clips.length === 0
        });
        this.clips.push(clip);
        this.activeClipId = clip.id;
        return clip;
    }

    /**
     * Updates metadata on a clip (name, duration, fps, loop, autoplay).
     * @param {string} clipId Target clip ID.
     * @param {object} patch Partial clip fields.
     * @returns {object | null}
     */
    updateClip(clipId, patch = {}) {
        const clip = this.clips.find((item) => item.id === clipId);
        if (!clip) {
            return null;
        }
        if (typeof patch.name === 'string' && patch.name.trim()) {
            clip.name = patch.name.trim();
        }
        if (patch.duration !== undefined) {
            clip.duration = this.clampDuration(patch.duration);
        }
        if (patch.fps !== undefined) {
            clip.fps = this.normalizeFps(patch.fps);
        }
        if (typeof patch.loop === 'boolean') {
            clip.loop = patch.loop;
        }
        if (typeof patch.autoplay === 'boolean') {
            clip.autoplay = patch.autoplay;
        }
        return clip;
    }

    /**
     * Removes a clip if at least one other clip remains.
     * @param {string} clipId Clip ID to delete.
     * @returns {boolean}
     */
    removeClip(clipId) {
        if (this.clips.length <= 1) {
            return false;
        }
        const index = this.clips.findIndex((item) => item.id === clipId);
        if (index === -1) {
            return false;
        }
        this.clips.splice(index, 1);
        if (this.activeClipId === clipId) {
            this.activeClipId = this.clips[Math.max(0, index - 1)].id;
        }
        return true;
    }

    /**
     * Finds or adds a property track on the active clip.
     * @param {{targetType: string, targetId: string, targetLabel: string, property: string}} spec Track spec.
     * @param {string} [clipId] Optional clip ID override.
     * @returns {object | null}
     */
    ensureTrack(spec, clipId = this.activeClipId) {
        const clip = this.getClip(clipId);
        if (!clip) {
            return null;
        }
        const existing = clip.tracks.find((track) => (
            track.targetType === spec.targetType
            && track.targetId === spec.targetId
            && track.property === spec.property
        ));
        if (existing) {
            if (spec.targetLabel) {
                existing.targetLabel = spec.targetLabel;
            }
            return existing;
        }
        const created = this.normalizeTrack({
            targetType: spec.targetType,
            targetId: spec.targetId,
            targetLabel: spec.targetLabel,
            property: spec.property,
            enabled: true,
            keyframes: []
        });
        if (!created) {
            return null;
        }
        clip.tracks.push(created);
        return created;
    }

    /**
     * Finds a track by ID in the active (or specified) clip.
     * @param {string} trackId Track identifier.
     * @param {string} [clipId] Optional clip identifier.
     * @returns {object | null}
     */
    getTrack(trackId, clipId = this.activeClipId) {
        const clip = this.getClip(clipId);
        return clip?.tracks.find((track) => track.id === trackId) ?? null;
    }

    /**
     * Removes a track from the active (or specified) clip.
     * @param {string} trackId Track identifier.
     * @param {string} [clipId] Optional clip identifier.
     * @returns {boolean}
     */
    removeTrack(trackId, clipId = this.activeClipId) {
        const clip = this.getClip(clipId);
        if (!clip) {
            return false;
        }
        const index = clip.tracks.findIndex((track) => track.id === trackId);
        if (index === -1) {
            return false;
        }
        clip.tracks.splice(index, 1);
        return true;
    }

    /**
     * Toggles whether a track participates in playback evaluation.
     * @param {string} trackId Track identifier.
     * @param {string} [clipId] Optional clip identifier.
     * @returns {boolean | null} New enabled state.
     */
    toggleTrack(trackId, clipId = this.activeClipId) {
        const track = this.getTrack(trackId, clipId);
        if (!track) {
            return null;
        }
        track.enabled = !track.enabled;
        return track.enabled;
    }

    /**
     * Inserts a new keyframe or overwrites an existing keyframe within `tolerance` seconds.
     * @param {string} trackId Target track ID.
     * @param {number} time Timestamp in seconds.
     * @param {number[] | number | boolean} value Keyframe value.
     * @param {object} [options] Optional easing, bezier, tolerance, and clipId.
     * @returns {object | null}
     */
    setKeyframe(trackId, time, value, options = {}) {
        const clip = this.getClip(options.clipId ?? this.activeClipId);
        const track = clip?.tracks.find((item) => item.id === trackId);
        if (!clip || !track) {
            return null;
        }
        const clampedTime = this.roundTime(Math.max(0, Math.min(clip.duration, Number(time) || 0)));
        const tolerance = Number.isFinite(options.tolerance) ? options.tolerance : 0.02;
        const existing = track.keyframes.find((kf) => Math.abs(kf.time - clampedTime) <= tolerance);
        const normalizedValue = this.normalizeValue(track.property, value);

        if (existing) {
            existing.time = clampedTime;
            existing.value = normalizedValue;
            if (options.easing && ANIMATION_EASING_MODES.includes(options.easing)) {
                existing.easing = options.easing;
            }
            if (options.bezier) {
                existing.bezier = this.normalizeBezier(options.bezier);
            }
            track.keyframes.sort((a, b) => a.time - b.time);
            return existing;
        }

        const created = this.normalizeKeyframe({
            time: clampedTime,
            value: normalizedValue,
            easing: options.easing ?? (track.property === 'visible' ? 'step' : 'easeInOut'),
            bezier: options.bezier
        }, track.property);
        track.keyframes.push(created);
        track.keyframes.sort((a, b) => a.time - b.time);
        return created;
    }

    /**
     * Updates an existing keyframe's time, value, easing, or cubic-bezier curve.
     * @param {string} trackId Track ID.
     * @param {string} keyframeId Keyframe ID.
     * @param {object} patch Partial keyframe fields.
     * @param {string} [clipId] Optional clip ID.
     * @returns {object | null}
     */
    updateKeyframe(trackId, keyframeId, patch = {}, clipId = this.activeClipId) {
        const clip = this.getClip(clipId);
        const track = clip?.tracks.find((item) => item.id === trackId);
        const keyframe = track?.keyframes.find((kf) => kf.id === keyframeId);
        if (!clip || !track || !keyframe) {
            return null;
        }
        if (patch.time !== undefined) {
            keyframe.time = this.roundTime(Math.max(0, Math.min(clip.duration, Number(patch.time) || 0)));
        }
        if (patch.value !== undefined) {
            keyframe.value = this.normalizeValue(track.property, patch.value);
        }
        if (patch.easing && ANIMATION_EASING_MODES.includes(patch.easing)) {
            keyframe.easing = patch.easing;
        }
        if (patch.bezier !== undefined) {
            keyframe.bezier = this.normalizeBezier(patch.bezier);
        }
        track.keyframes.sort((a, b) => a.time - b.time);
        return keyframe;
    }

    /**
     * Deletes a keyframe by ID.
     * @param {string} trackId Track ID.
     * @param {string} keyframeId Keyframe ID.
     * @param {string} [clipId] Optional clip ID.
     * @returns {boolean}
     */
    removeKeyframe(trackId, keyframeId, clipId = this.activeClipId) {
        const track = this.getTrack(trackId, clipId);
        if (!track) {
            return false;
        }
        const index = track.keyframes.findIndex((kf) => kf.id === keyframeId);
        if (index === -1) {
            return false;
        }
        track.keyframes.splice(index, 1);
        return true;
    }

    /**
     * Finds a keyframe on a track close to the given playhead timestamp.
     * @param {string} trackId Track ID.
     * @param {number} time Timestamp in seconds.
     * @param {number} [tolerance=0.025] Match window in seconds.
     * @returns {object | null}
     */
    findKeyframeAt(trackId, time, tolerance = 0.025) {
        const track = this.getTrack(trackId);
        if (!track) {
            return null;
        }
        return track.keyframes.find((kf) => Math.abs(kf.time - time) <= tolerance) ?? null;
    }

    /**
     * Serializes the complete animation store into a clean JSON document (`animation.json`).
     * @returns {object}
     */
    toDocument() {
        return {
            format: ANIMATION_FORMAT,
            version: ANIMATION_VERSION,
            activeClipId: this.activeClipId,
            clips: this.clips.map((clip) => ({
                id: clip.id,
                name: clip.name,
                duration: clip.duration,
                fps: clip.fps,
                loop: clip.loop,
                autoplay: clip.autoplay,
                tracks: clip.tracks.map((track) => ({
                    id: track.id,
                    targetType: track.targetType,
                    targetId: track.targetId,
                    targetLabel: track.targetLabel,
                    property: track.property,
                    enabled: track.enabled,
                    keyframes: track.keyframes.map((kf) => ({
                        id: kf.id,
                        time: kf.time,
                        value: Array.isArray(kf.value) ? [...kf.value] : kf.value,
                        easing: kf.easing,
                        ...(kf.easing === 'bezier' ? {bezier: [...kf.bezier]} : {})
                    }))
                }))
            }))
        };
    }

    /**
     * Loads and validates an animation document into this store.
     * @param {object | null | undefined} document Serialized animation payload.
     */
    loadFromDocument(document) {
        if (!document || typeof document !== 'object' || !Array.isArray(document.clips) || document.clips.length === 0) {
            this.reset();
            return;
        }
        const normalizedClips = document.clips
            .map((clip) => this.createClipRecord(clip))
            .filter(Boolean);
        if (normalizedClips.length === 0) {
            this.reset();
            return;
        }
        this.clips = normalizedClips;
        this.activeClipId = normalizedClips.some((clip) => clip.id === document.activeClipId)
            ? document.activeClipId
            : normalizedClips[0].id;
    }

}
