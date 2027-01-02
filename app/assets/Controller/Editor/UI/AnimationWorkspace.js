import {AnimationEvaluator} from '../Animation/AnimationEvaluator.js';

/**
 * Interactive After-Effects-style Animation Workspace docked below the 3D viewport.
 * Manages timeline scrubbing, play/pause/loop transport, multi-clip switching, target/property
 * tracks (objects, camera, lights, wind), draggable keyframe diamonds, cubic-bezier/easing
 * inspection, keyboard shortcuts (`Space`, `K`, `Delete`), and live 3D scene evaluation.
 */
export class AnimationWorkspace {
    static TIMELINE_PADDING_LEFT = 16;
    static TIMELINE_PADDING_RIGHT = 40;

    /**
     * @param {object} options Workspace collaborators and callbacks.
     * @param {HTMLElement} options.host Root `.trail-viewer` container.
     * @param {import('../Animation/AnimationStore.js').AnimationStore} options.store Active scene animation store.
     * @param {() => object} options.getContext Returns `{scene, controls, groups, markers, cameraPanel}`.
     * @param {() => void} options.onSceneMutated Called whenever timeline playback/scrubbing updates the 3D scene.
     * @param {() => void} options.onStoreChange Called whenever clips/tracks/keyframes are edited (records undo history).
     * @param {AbortSignal} options.signal Editor lifecycle abort signal.
     */
    constructor({
        host,
        store,
        getContext,
        onSceneMutated,
        onStoreChange,
        signal
    }) {
        this.host = host;
        this.store = store;
        this.getContext = getContext;
        this.onSceneMutated = onSceneMutated;
        this.onStoreChange = onStoreChange;
        this.signal = signal;

        this.evaluator = new AnimationEvaluator();
        this.root = host.querySelector('[data-animation-workspace]');
        this.active = false;
        this.playing = false;
        this.allowBackgroundPlayback = false;
        this.currentTime = 0;
        this.pixelsPerSecond = 90;
        this.lastTickTime = null;
        this.playbackFrame = null;
        this.selectedTrackId = null;
        this.selectedKeyframeId = null;
        this.targetSections = [];
        this.scrubbing = false;
        this.draggingKeyframe = null;

        if (!this.root) {
            return;
        }

        this.resizer = this.root.querySelector('[data-animation-resizer]');
        this.clipSelect = this.root.querySelector('[data-animation-clip]');
        this.addClipButton = this.root.querySelector('[data-animation-add-clip]');
        this.deleteClipButton = this.root.querySelector('[data-animation-delete-clip]');
        this.rewindButton = this.root.querySelector('[data-animation-rewind]');
        this.playButton = this.root.querySelector('[data-animation-play]');
        this.playLabel = this.root.querySelector('[data-animation-play-label]');
        this.stopButton = this.root.querySelector('[data-animation-stop]');
        this.loopButton = this.root.querySelector('[data-animation-loop]');
        this.autoplayButton = this.root.querySelector('[data-animation-autoplay]');
        this.timecode = this.root.querySelector('[data-animation-timecode]');
        this.durationInput = this.root.querySelector('[data-animation-duration]');
        this.fpsSelect = this.root.querySelector('[data-animation-fps]');
        this.zoomInput = this.root.querySelector('[data-animation-zoom]');
        this.keyAllButton = this.root.querySelector('[data-animation-key-all]');

        this.addTrackForm = this.root.querySelector('[data-animation-add-track-form]');
        this.targetSelect = this.root.querySelector('[data-animation-target-select]');
        this.propertySelect = this.root.querySelector('[data-animation-property-select]');
        this.trackList = this.root.querySelector('[data-animation-track-list]');

        this.timelineScroll = this.root.querySelector('[data-animation-timeline-scroll]');
        this.timelineCanvas = this.root.querySelector('[data-animation-timeline-canvas]');
        this.ruler = this.root.querySelector('[data-animation-ruler]');
        this.lanes = this.root.querySelector('[data-animation-lanes]');
        this.playhead = this.root.querySelector('[data-animation-playhead]');

        this.inspector = this.root.querySelector('[data-animation-inspector]');
        this.inspectorTitle = this.root.querySelector('[data-animation-inspector-title]');
        this.kfTimeInput = this.root.querySelector('[data-animation-kf-time]');
        this.kfValuesHost = this.root.querySelector('[data-animation-kf-values]');
        this.kfEasingSelect = this.root.querySelector('[data-animation-kf-easing]');
        this.kfBezierHost = this.root.querySelector('[data-animation-kf-bezier]');
        this.kfBezierSvg = this.root.querySelector('[data-animation-bezier-svg]');
        this.kfBezierInputs = Array.from(this.root.querySelectorAll('[data-bezier-index]'));
        this.kfCaptureButton = this.root.querySelector('[data-animation-kf-capture]');
        this.kfDeleteButton = this.root.querySelector('[data-animation-kf-delete]');

        this.bindEvents();
    }

    /**
     * Attaches UI, scrubbing, drag, resizer, and keyboard event handlers.
     */
    bindEvents() {
        const opts = {signal: this.signal};

        this.clipSelect?.addEventListener('change', () => {
            this.pause();
            this.store.setActiveClip(this.clipSelect.value);
            this.currentTime = 0;
            this.selectedTrackId = null;
            this.selectedKeyframeId = null;
            this.applyAtCurrentTime();
            this.render();
        }, opts);

        this.addClipButton?.addEventListener('click', () => {
            this.pause();
            const suggested = `Animation ${this.store.listClips().length + 1}`;
            const entered = window.prompt('Name des neuen Animations-Clips:', suggested);
            if (entered === null) {
                return;
            }
            this.store.addClip(entered || suggested);
            this.currentTime = 0;
            this.selectedTrackId = null;
            this.selectedKeyframeId = null;
            this.onStoreChange?.();
            this.render();
        }, opts);

        this.deleteClipButton?.addEventListener('click', () => {
            const clip = this.store.getActiveClip();
            if (!clip || this.store.listClips().length <= 1) {
                return;
            }
            this.pause();
            this.store.removeClip(clip.id);
            this.currentTime = 0;
            this.selectedTrackId = null;
            this.selectedKeyframeId = null;
            this.onStoreChange?.();
            this.applyAtCurrentTime();
            this.render();
        }, opts);

        this.rewindButton?.addEventListener('click', () => {
            this.setTime(0);
        }, opts);

        this.playButton?.addEventListener('click', () => {
            this.togglePlay();
        }, opts);

        this.stopButton?.addEventListener('click', () => {
            this.pause();
            this.setTime(0);
        }, opts);

        this.loopButton?.addEventListener('click', () => {
            const clip = this.store.getActiveClip();
            if (!clip) {
                return;
            }
            this.store.updateClip(clip.id, {loop: !clip.loop});
            this.onStoreChange?.();
            this.syncToolbar();
        }, opts);

        this.autoplayButton?.addEventListener('click', () => {
            const clip = this.store.getActiveClip();
            if (!clip) {
                return;
            }
            this.store.updateClip(clip.id, {autoplay: !clip.autoplay});
            this.onStoreChange?.();
            this.syncToolbar();
        }, opts);

        this.durationInput?.addEventListener('change', () => {
            const clip = this.store.getActiveClip();
            if (!clip) {
                return;
            }
            this.store.updateClip(clip.id, {duration: Number(this.durationInput.value)});
            this.currentTime = Math.min(this.currentTime, clip.duration);
            this.onStoreChange?.();
            this.render();
        }, opts);

        this.fpsSelect?.addEventListener('change', () => {
            const clip = this.store.getActiveClip();
            if (!clip) {
                return;
            }
            this.store.updateClip(clip.id, {fps: Number(this.fpsSelect.value)});
            this.onStoreChange?.();
            this.render();
        }, opts);

        this.zoomInput?.addEventListener('input', () => {
            this.pixelsPerSecond = Math.max(40, Math.min(240, Number(this.zoomInput.value) || 90));
            this.renderTimeline();
        }, opts);

        this.keyAllButton?.addEventListener('click', () => {
            this.captureKeyframeShortcut();
        }, opts);

        this.targetSelect?.addEventListener('change', () => {
            this.syncPropertyOptions();
        }, opts);

        this.addTrackForm?.addEventListener('submit', (event) => {
            event.preventDefault();
            this.handleAddTrack();
        }, opts);

        this.ruler?.addEventListener('pointerdown', (event) => {
            if (event.button !== 0) {
                return;
            }
            this.pause();
            this.scrubbing = true;
            this.ruler.setPointerCapture(event.pointerId);
            this.setTimeFromClientX(event.clientX);
        }, opts);

        this.ruler?.addEventListener('pointermove', (event) => {
            if (this.scrubbing) {
                this.setTimeFromClientX(event.clientX);
            }
        }, opts);

        const endScrub = (event) => {
            if (this.scrubbing) {
                this.scrubbing = false;
                if (this.ruler?.hasPointerCapture(event.pointerId)) {
                    this.ruler.releasePointerCapture(event.pointerId);
                }
            }
        };
        this.ruler?.addEventListener('pointerup', endScrub, opts);
        this.ruler?.addEventListener('pointercancel', endScrub, opts);

        this.ruler?.addEventListener('keydown', (event) => {
            const clip = this.store.getActiveClip();
            if (!clip) {
                return;
            }
            const step = 1 / clip.fps;
            if (event.key === 'ArrowRight') {
                event.preventDefault();
                this.setTime(this.currentTime + step);
            } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                this.setTime(this.currentTime - step);
            } else if (event.key === 'Home') {
                event.preventDefault();
                this.setTime(0);
            } else if (event.key === 'End') {
                event.preventDefault();
                this.setTime(clip.duration);
            }
        }, opts);

        this.bindInspectorEvents(opts);
        this.bindResizerEvents(opts);

        window.addEventListener('keydown', (event) => {
            if (!this.active || this.isTextInputFocused(event.target)) {
                return;
            }
            if (event.code === 'Space' && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault();
                this.togglePlay();
            } else if (event.code === 'KeyK' && !event.ctrlKey && !event.metaKey && !event.altKey) {
                event.preventDefault();
                this.captureKeyframeShortcut();
            } else if ((event.key === 'Delete' || event.key === 'Backspace') && this.selectedTrackId && this.selectedKeyframeId) {
                event.preventDefault();
                this.deleteSelectedKeyframe();
            }
        }, opts);
    }

    /**
     * Attaches change handlers for the bottom Keyframe Inspector bar.
     * @param {{signal: AbortSignal}} opts Listener options.
     */
    bindInspectorEvents(opts) {
        this.kfTimeInput?.addEventListener('change', () => {
            const {track, keyframe} = this.getSelectedKeyframe();
            if (!track || !keyframe) {
                return;
            }
            const nextTime = Number(this.kfTimeInput.value);
            this.store.updateKeyframe(track.id, keyframe.id, {time: nextTime});
            this.currentTime = keyframe.time;
            this.onStoreChange?.();
            this.applyAtCurrentTime();
            this.render();
        }, opts);

        this.kfEasingSelect?.addEventListener('change', () => {
            const {track, keyframe} = this.getSelectedKeyframe();
            if (!track || !keyframe) {
                return;
            }
            this.store.updateKeyframe(track.id, keyframe.id, {easing: this.kfEasingSelect.value});
            this.onStoreChange?.();
            this.applyAtCurrentTime();
            this.render();
        }, opts);

        for (const input of this.kfBezierInputs) {
            input.addEventListener('change', () => {
                const {track, keyframe} = this.getSelectedKeyframe();
                if (!track || !keyframe) {
                    return;
                }
                const idx = Number(input.dataset.bezierIndex);
                const next = [...(keyframe.bezier ?? [0.42, 0, 0.58, 1])];
                next[idx] = Number(input.value);
                this.store.updateKeyframe(track.id, keyframe.id, {easing: 'bezier', bezier: next});
                this.onStoreChange?.();
                this.applyAtCurrentTime();
                this.renderInspector();
            }, opts);
        }

        this.kfCaptureButton?.addEventListener('click', () => {
            const {track, keyframe} = this.getSelectedKeyframe();
            if (!track || !keyframe) {
                return;
            }
            const liveValue = this.evaluator.captureValue(
                this.getContext(),
                track.targetType,
                track.targetId,
                track.property
            );
            if (liveValue === null) {
                return;
            }
            this.store.updateKeyframe(track.id, keyframe.id, {value: liveValue});
            this.onStoreChange?.();
            this.applyAtCurrentTime();
            this.renderInspector();
        }, opts);

        this.kfDeleteButton?.addEventListener('click', () => {
            this.deleteSelectedKeyframe();
        }, opts);
    }

    /**
     * Enables dragging the top splitter handle to resize the docked timeline height.
     * @param {{signal: AbortSignal}} opts Listener options.
     */
    bindResizerEvents(opts) {
        let startY = 0;
        let startHeight = 0;
        let resizing = false;

        this.resizer?.addEventListener('pointerdown', (event) => {
            if (event.button !== 0 || !this.root) {
                return;
            }
            resizing = true;
            startY = event.clientY;
            startHeight = this.root.getBoundingClientRect().height;
            this.resizer.setPointerCapture(event.pointerId);
        }, opts);

        this.resizer?.addEventListener('pointermove', (event) => {
            if (!resizing || !this.root) {
                return;
            }
            const delta = startY - event.clientY;
            const maxH = Math.max(260, Math.round(window.innerHeight * 0.65));
            const nextHeight = Math.max(200, Math.min(maxH, Math.round(startHeight + delta)));
            this.root.style.setProperty('--animation-dock-height', `${nextHeight}px`);
        }, opts);

        const stopResize = (event) => {
            if (!resizing) {
                return;
            }
            resizing = false;
            if (this.resizer?.hasPointerCapture(event.pointerId)) {
                this.resizer.releasePointerCapture(event.pointerId);
            }
        };
        this.resizer?.addEventListener('pointerup', stopResize, opts);
        this.resizer?.addEventListener('pointercancel', stopResize, opts);
    }

    /**
     * Activates or deactivates the docked Animation workspace.
     * @param {boolean} active True when switching to the Animation tab.
     */
    setActive(active) {
        this.active = Boolean(active);
        if (!this.root) {
            return;
        }
        this.root.hidden = !this.active;
        if (!this.active) {
            this.pause();
            return;
        }
        this.refresh();
    }

    /**
     * Refreshes target selectors, track rows, keyframe lanes, and inspector after scene/store changes.
     */
    refresh() {
        if (!this.root) {
            return;
        }
        this.targetSections = this.evaluator.collectTargets(this.getContext());
        this.populateTargetSelect();
        const clip = this.store.getActiveClip();
        if (clip && this.currentTime > clip.duration) {
            this.currentTime = clip.duration;
        }
        this.render();
    }

    /**
     * Populates the grouped target dropdown for adding new property tracks.
     */
    populateTargetSelect() {
        if (!this.targetSelect) {
            return;
        }
        const previous = this.targetSelect.value;
        this.targetSelect.textContent = '';

        for (const section of this.targetSections) {
            const optgroup = document.createElement('optgroup');
            optgroup.label = section.group;
            for (const target of section.targets) {
                const option = document.createElement('option');
                option.value = `${target.targetType}|${target.targetId}`;
                option.textContent = target.targetLabel;
                optgroup.append(option);
            }
            this.targetSelect.append(optgroup);
        }

        if (previous && Array.from(this.targetSelect.options).some((opt) => opt.value === previous)) {
            this.targetSelect.value = previous;
        }
        this.syncPropertyOptions();
    }

    /**
     * Updates the property selector to match the currently chosen target category.
     */
    syncPropertyOptions() {
        if (!this.targetSelect || !this.propertySelect) {
            return;
        }
        const [targetType] = (this.targetSelect.value || 'camera|camera').split('|');
        const props = AnimationEvaluator.getPropertiesForType(targetType);
        const previous = this.propertySelect.value;
        this.propertySelect.textContent = '';
        for (const prop of props) {
            const option = document.createElement('option');
            option.value = prop.key;
            option.textContent = prop.label;
            this.propertySelect.append(option);
        }
        if (previous && props.some((prop) => prop.key === previous)) {
            this.propertySelect.value = previous;
        }
    }

    /**
     * Creates (or reveals) a track for the selected target/property and seeds a keyframe at the playhead.
     */
    handleAddTrack() {
        if (!this.targetSelect || !this.propertySelect) {
            return;
        }
        const rawTarget = this.targetSelect.value;
        const sep = rawTarget.indexOf('|');
        if (sep === -1) {
            return;
        }
        const targetType = rawTarget.slice(0, sep);
        const targetId = rawTarget.slice(sep + 1);
        const targetLabel = this.targetSelect.selectedOptions[0]?.textContent?.trim() || targetId;
        const property = this.propertySelect.value;
        if (!property) {
            return;
        }

        const track = this.store.ensureTrack({targetType, targetId, targetLabel, property});
        if (!track) {
            return;
        }
        this.selectedTrackId = track.id;

        const liveValue = this.evaluator.captureValue(this.getContext(), targetType, targetId, property);
        if (liveValue !== null && track.keyframes.length === 0) {
            const kf = this.store.setKeyframe(track.id, this.currentTime, liveValue);
            this.selectedKeyframeId = kf?.id ?? null;
        }

        this.onStoreChange?.();
        this.render();
    }

    /**
     * Captures a keyframe at the playhead for the selected track, or across all tracks in the active clip.
     */
    captureKeyframeShortcut() {
        const clip = this.store.getActiveClip();
        if (!clip) {
            return;
        }
        if (clip.tracks.length === 0) {
            this.handleAddTrack();
            return;
        }
        const targetTracks = this.selectedTrackId
            ? clip.tracks.filter((track) => track.id === this.selectedTrackId)
            : clip.tracks;
        const list = targetTracks.length > 0 ? targetTracks : clip.tracks;

        let lastKf = null;
        let lastTrackId = null;
        for (const track of list) {
            const liveValue = this.evaluator.captureValue(
                this.getContext(),
                track.targetType,
                track.targetId,
                track.property
            );
            if (liveValue === null) {
                continue;
            }
            lastKf = this.store.setKeyframe(track.id, this.currentTime, liveValue);
            lastTrackId = track.id;
        }
        if (lastKf && lastTrackId) {
            this.selectedTrackId = lastTrackId;
            this.selectedKeyframeId = lastKf.id;
            this.onStoreChange?.();
            this.render();
        }
    }

    /**
     * Removes the currently selected keyframe and refreshes the scene.
     */
    deleteSelectedKeyframe() {
        if (!this.selectedTrackId || !this.selectedKeyframeId) {
            return;
        }
        if (this.store.removeKeyframe(this.selectedTrackId, this.selectedKeyframeId)) {
            this.selectedKeyframeId = null;
            this.onStoreChange?.();
            this.applyAtCurrentTime();
            this.render();
        }
    }

    /**
     * Toggles timeline playback on/off.
     */
    togglePlay() {
        if (this.playing) {
            this.pause();
        } else {
            this.play();
        }
    }

    /**
     * Starts real-time playback of the active animation clip.
     */
    play() {
        const clip = this.store.getActiveClip();
        if (!clip) {
            return;
        }
        if (!clip.loop && this.currentTime >= clip.duration - 0.001) {
            this.currentTime = 0;
        }
        this.playing = true;
        this.lastTickTime = performance.now();
        this.syncToolbar();
        this.schedulePlaybackFrame();
    }

    /**
     * Starts a named or active clip programmatically (e.g. from the Scripting Workspace test-run).
     * @param {string | null} [clipIdOrName=null] Optional clip ID or name.
     * @param {{loop?: boolean, reset?: boolean}} [options] Playback options.
     * @returns {boolean} True when a clip with keyframes was started.
     */
    playClip(clipIdOrName = null, options = {}) {
        const clip = this.store.getClip(clipIdOrName);
        if (!clip || !clip.tracks.some((track) => track.enabled && track.keyframes.length > 0)) {
            return false;
        }
        this.store.setActiveClip(clip.id);
        if (typeof options.loop === 'boolean') {
            this.store.updateClip(clip.id, {loop: options.loop});
        }
        if (options.reset !== false) {
            this.currentTime = 0;
        }
        this.allowBackgroundPlayback = true;
        this.playing = true;
        this.lastTickTime = performance.now();
        this.applyAtCurrentTime();
        this.schedulePlaybackFrame();
        return true;
    }

    /**
     * Stops playback and resets the playhead to 0.
     */
    stop() {
        this.allowBackgroundPlayback = false;
        this.pause();
        this.currentTime = 0;
    }

    /**
     * Pauses real-time playback without resetting the playhead position.
     */
    pause() {
        this.playing = false;
        this.allowBackgroundPlayback = false;
        this.lastTickTime = null;
        if (this.playbackFrame !== null) {
            cancelAnimationFrame(this.playbackFrame);
            this.playbackFrame = null;
        }
        this.syncToolbar();
    }

    /**
     * Advances the playhead on each animation frame and evaluates all enabled tracks.
     */
    schedulePlaybackFrame() {
        if (!this.playing || this.playbackFrame !== null) {
            return;
        }
        this.playbackFrame = requestAnimationFrame((now) => {
            this.playbackFrame = null;
            if (!this.playing || (!this.active && !this.allowBackgroundPlayback)) {
                return;
            }
            const clip = this.store.getActiveClip();
            if (!clip) {
                this.pause();
                return;
            }
            const dt = this.lastTickTime === null ? 0 : Math.min(0.1, (now - this.lastTickTime) / 1000);
            this.lastTickTime = now;
            let next = this.currentTime + dt;

            if (next >= clip.duration) {
                if (clip.loop) {
                    next = clip.duration > 0 ? next % clip.duration : 0;
                } else {
                    this.currentTime = clip.duration;
                    this.applyAtCurrentTime();
                    this.updatePlayheadVisuals();
                    this.pause();
                    return;
                }
            }

            this.currentTime = next;
            this.applyAtCurrentTime();
            this.updatePlayheadVisuals();
            this.schedulePlaybackFrame();
        });
    }

    /**
     * Sets the playhead position cleanly, evaluates the 3D scene, and updates timeline UI.
     * @param {number} seconds Target timestamp in seconds.
     */
    setTime(seconds) {
        const clip = this.store.getActiveClip();
        const duration = clip?.duration ?? 10;
        this.currentTime = Math.max(0, Math.min(duration, Number(seconds) || 0));
        this.applyAtCurrentTime();
        this.updatePlayheadVisuals();
        this.renderTrackList();
    }

    /**
     * Converts a pointer clientX over the timeline ruler/lanes into a snapped timestamp and scrubs to it.
     * @param {number} clientX Pointer X coordinate in viewport space.
     */
    setTimeFromClientX(clientX) {
        const clip = this.store.getActiveClip();
        if (!clip || !this.timelineCanvas) {
            return;
        }
        const rect = this.timelineCanvas.getBoundingClientRect();
        const x = clientX - rect.left - AnimationWorkspace.TIMELINE_PADDING_LEFT;
        const rawTime = Math.max(0, Math.min(clip.duration, x / this.pixelsPerSecond));
        const snapped = Math.round(rawTime * clip.fps) / clip.fps;
        this.setTime(snapped);
    }

    /**
     * Evaluates the active animation clip at `this.currentTime` and requests a viewport redraw.
     */
    applyAtCurrentTime() {
        const clip = this.store.getActiveClip();
        if (!clip) {
            return;
        }
        const mutated = this.evaluator.applyClipAtTime(clip, this.currentTime, this.getContext());
        if (mutated) {
            this.onSceneMutated?.();
        }
    }

    /**
     * Renders the complete Animation dock (toolbar, track list, ruler/lanes, playhead, and keyframe inspector).
     */
    render() {
        this.syncToolbar();
        this.renderTrackList();
        this.renderTimeline();
        this.renderInspector();
    }

    /**
     * Synchronizes clip selector, transport controls, duration, FPS, and timecode readout.
     */
    syncToolbar() {
        const clip = this.store.getActiveClip();
        if (!clip) {
            return;
        }
        if (this.clipSelect) {
            this.clipSelect.textContent = '';
            for (const entry of this.store.listClips()) {
                const option = document.createElement('option');
                option.value = entry.id;
                option.textContent = entry.name;
                this.clipSelect.append(option);
            }
            this.clipSelect.value = clip.id;
        }
        if (this.deleteClipButton) {
            this.deleteClipButton.disabled = this.store.listClips().length <= 1;
        }
        if (this.playButton) {
            const icon = this.playButton.querySelector('i');
            if (icon) {
                icon.className = this.playing ? 'fa-solid fa-pause' : 'fa-solid fa-play';
            }
            this.playButton.classList.toggle('is-playing', this.playing);
        }
        if (this.playLabel) {
            this.playLabel.textContent = this.playing ? 'Pause' : 'Play';
        }
        this.loopButton?.setAttribute('aria-pressed', String(clip.loop));
        this.autoplayButton?.setAttribute('aria-pressed', String(clip.autoplay));
        if (this.durationInput && document.activeElement !== this.durationInput) {
            this.durationInput.value = String(clip.duration);
        }
        if (this.fpsSelect) {
            this.fpsSelect.value = String(clip.fps);
        }
        this.updatePlayheadVisuals();
    }

    /**
     * Updates the playhead CSS position, ARIA value, and monospace timecode text.
     */
    updatePlayheadVisuals() {
        const clip = this.store.getActiveClip();
        const duration = clip?.duration ?? 10;
        if (this.timecode) {
            this.timecode.textContent = `${this.formatTime(this.currentTime)} / ${this.formatTime(duration)}`;
        }
        if (this.playhead) {
            const x = AnimationWorkspace.TIMELINE_PADDING_LEFT + this.currentTime * this.pixelsPerSecond;
            this.playhead.style.transform = `translateX(${x}px)`;
        }
        if (this.ruler) {
            this.ruler.setAttribute('aria-valuemax', String(duration));
            this.ruler.setAttribute('aria-valuenow', String(Math.round(this.currentTime * 100) / 100));
        }
    }

    /**
     * Renders the left track hierarchy list with enable eyes, keyframe diamond toggles, and delete buttons.
     */
    renderTrackList() {
        if (!this.trackList) {
            return;
        }
        const clip = this.store.getActiveClip();
        this.trackList.textContent = '';

        if (!clip || clip.tracks.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'editor-animation__empty';
            empty.textContent = 'Noch keine Spuren. Wähle oben ein Ziel (z. B. Kamera, Objekt, Licht oder Wind) und klicke „+ Spur“.';
            this.trackList.append(empty);
            return;
        }

        for (const track of clip.tracks) {
            const row = document.createElement('div');
            row.className = 'editor-animation__track-row';
            row.setAttribute('role', 'listitem');
            row.classList.toggle('is-selected', track.id === this.selectedTrackId);
            row.classList.toggle('is-muted', !track.enabled);

            const eyeBtn = document.createElement('button');
            eyeBtn.type = 'button';
            eyeBtn.className = 'editor-animation__row-btn';
            eyeBtn.title = track.enabled ? 'Spur stummschalten' : 'Spur aktivieren';
            eyeBtn.setAttribute('aria-pressed', String(track.enabled));
            eyeBtn.innerHTML = `<i class="fa-solid ${track.enabled ? 'fa-eye' : 'fa-eye-slash'}" aria-hidden="true"></i>`;
            eyeBtn.addEventListener('click', (event) => {
                event.stopPropagation();
                this.store.toggleTrack(track.id);
                this.onStoreChange?.();
                this.applyAtCurrentTime();
                this.render();
            });

            const labelBtn = document.createElement('button');
            labelBtn.type = 'button';
            labelBtn.className = 'editor-animation__track-label';
            const propMeta = AnimationEvaluator.getPropertyMeta(track.targetType, track.property);
            const targetSpan = document.createElement('strong');
            targetSpan.textContent = track.targetLabel;
            const propSpan = document.createElement('span');
            propSpan.textContent = propMeta?.label ?? track.property;
            labelBtn.append(targetSpan, propSpan);
            labelBtn.addEventListener('click', () => {
                this.selectedTrackId = track.id;
                const kfAtPlayhead = this.store.findKeyframeAt(track.id, this.currentTime);
                this.selectedKeyframeId = kfAtPlayhead?.id ?? null;
                this.render();
            });

            const keyAtNow = this.store.findKeyframeAt(track.id, this.currentTime);
            const keyBtn = document.createElement('button');
            keyBtn.type = 'button';
            keyBtn.className = 'editor-animation__row-btn editor-animation__row-btn--key';
            keyBtn.classList.toggle('is-active', Boolean(keyAtNow));
            keyBtn.title = keyAtNow
                ? 'Keyframe an dieser Position entfernen'
                : 'Keyframe mit aktuellem Szenenwert setzen';
            keyBtn.innerHTML = '<i class="fa-solid fa-diamond" aria-hidden="true"></i>';
            keyBtn.addEventListener('click', (event) => {
                event.stopPropagation();
                if (keyAtNow) {
                    this.store.removeKeyframe(track.id, keyAtNow.id);
                    if (this.selectedKeyframeId === keyAtNow.id) {
                        this.selectedKeyframeId = null;
                    }
                } else {
                    const liveValue = this.evaluator.captureValue(
                        this.getContext(),
                        track.targetType,
                        track.targetId,
                        track.property
                    );
                    if (liveValue !== null) {
                        const created = this.store.setKeyframe(track.id, this.currentTime, liveValue);
                        this.selectedTrackId = track.id;
                        this.selectedKeyframeId = created?.id ?? null;
                    }
                }
                this.onStoreChange?.();
                this.applyAtCurrentTime();
                this.render();
            });

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'editor-animation__row-btn editor-animation__row-btn--delete';
            delBtn.title = 'Spur entfernen';
            delBtn.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
            delBtn.addEventListener('click', (event) => {
                event.stopPropagation();
                this.store.removeTrack(track.id);
                if (this.selectedTrackId === track.id) {
                    this.selectedTrackId = null;
                    this.selectedKeyframeId = null;
                }
                this.onStoreChange?.();
                this.render();
            });

            row.append(eyeBtn, labelBtn, keyBtn, delBtn);
            this.trackList.append(row);
        }
    }

    /**
     * Renders the time ruler ticks and per-track keyframe lanes with draggable diamonds.
     */
    renderTimeline() {
        const clip = this.store.getActiveClip();
        if (!clip || !this.timelineCanvas || !this.ruler || !this.lanes) {
            return;
        }
        const padLeft = AnimationWorkspace.TIMELINE_PADDING_LEFT;
        const totalWidth = Math.max(
            this.timelineScroll?.clientWidth ?? 600,
            Math.ceil(padLeft + clip.duration * this.pixelsPerSecond + AnimationWorkspace.TIMELINE_PADDING_RIGHT)
        );
        this.timelineCanvas.style.width = `${totalWidth}px`;

        this.ruler.textContent = '';
        const majorStep = this.pixelsPerSecond >= 110 ? 0.5 : (this.pixelsPerSecond >= 60 ? 1 : 2);
        const subDivisions = majorStep >= 1 ? 4 : 2;
        const tickCount = Math.ceil((clip.duration / majorStep) * subDivisions);
        for (let i = 0; i <= tickCount; i++) {
            const t = (i / subDivisions) * majorStep;
            if (t > clip.duration + 1e-4) {
                break;
            }
            const isMajor = i % subDivisions === 0;
            const tick = document.createElement('div');
            tick.className = isMajor
                ? 'editor-animation__tick editor-animation__tick--major'
                : 'editor-animation__tick';
            tick.style.left = `${padLeft + t * this.pixelsPerSecond}px`;
            if (isMajor) {
                const label = document.createElement('span');
                label.textContent = `${t.toFixed(majorStep < 1 ? 1 : 0)}s`;
                tick.append(label);
            }
            this.ruler.append(tick);
        }

        const endMarker = document.createElement('div');
        endMarker.className = 'editor-animation__end-marker';
        endMarker.style.left = `${padLeft + clip.duration * this.pixelsPerSecond}px`;
        this.ruler.append(endMarker);

        this.lanes.textContent = '';
        for (const track of clip.tracks) {
            const lane = document.createElement('div');
            lane.className = 'editor-animation__lane';
            lane.classList.toggle('is-selected', track.id === this.selectedTrackId);
            lane.classList.toggle('is-muted', !track.enabled);

            lane.addEventListener('dblclick', (event) => {
                const rect = this.timelineCanvas.getBoundingClientRect();
                const rawTime = Math.max(0, Math.min(clip.duration, (event.clientX - rect.left - padLeft) / this.pixelsPerSecond));
                const snapped = Math.round(rawTime * clip.fps) / clip.fps;
                const liveValue = this.evaluator.captureValue(
                    this.getContext(),
                    track.targetType,
                    track.targetId,
                    track.property
                );
                if (liveValue === null) {
                    return;
                }
                const kf = this.store.setKeyframe(track.id, snapped, liveValue);
                this.selectedTrackId = track.id;
                this.selectedKeyframeId = kf?.id ?? null;
                this.currentTime = snapped;
                this.onStoreChange?.();
                this.applyAtCurrentTime();
                this.render();
            });

            if (track.keyframes.length >= 2) {
                const firstX = padLeft + track.keyframes[0].time * this.pixelsPerSecond;
                const lastX = padLeft + track.keyframes[track.keyframes.length - 1].time * this.pixelsPerSecond;
                const spanBar = document.createElement('div');
                spanBar.className = 'editor-animation__span';
                spanBar.style.left = `${firstX}px`;
                spanBar.style.width = `${Math.max(2, lastX - firstX)}px`;
                lane.append(spanBar);
            }

            for (const kf of track.keyframes) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = `editor-animation__keyframe editor-animation__keyframe--${kf.easing}`;
                btn.classList.toggle('is-selected', track.id === this.selectedTrackId && kf.id === this.selectedKeyframeId);
                btn.style.left = `${padLeft + kf.time * this.pixelsPerSecond}px`;
                btn.title = `${track.targetLabel} · ${track.property} @ ${kf.time.toFixed(2)}s (${kf.easing})`;
                btn.setAttribute('aria-label', `Keyframe bei ${kf.time.toFixed(2)} Sekunden`);

                btn.addEventListener('pointerdown', (event) => {
                    if (event.button !== 0) {
                        return;
                    }
                    event.stopPropagation();
                    this.pause();
                    this.selectedTrackId = track.id;
                    this.selectedKeyframeId = kf.id;
                    this.currentTime = kf.time;
                    this.applyAtCurrentTime();
                    this.updatePlayheadVisuals();
                    this.renderInspector();

                    let moved = false;
                    const startX = event.clientX;
                    const initialTime = kf.time;
                    btn.setPointerCapture(event.pointerId);

                    const onMove = (moveEvent) => {
                        const dx = moveEvent.clientX - startX;
                        if (!moved && Math.abs(dx) < 3) {
                            return;
                        }
                        moved = true;
                        const nextRaw = Math.max(0, Math.min(clip.duration, initialTime + dx / this.pixelsPerSecond));
                        const nextTime = Math.round(nextRaw * clip.fps) / clip.fps;
                        this.store.updateKeyframe(track.id, kf.id, {time: nextTime});
                        this.currentTime = nextTime;
                        btn.style.left = `${padLeft + nextTime * this.pixelsPerSecond}px`;
                        this.applyAtCurrentTime();
                        this.updatePlayheadVisuals();
                        if (this.kfTimeInput) {
                            this.kfTimeInput.value = String(nextTime);
                        }
                    };

                    const onUp = (upEvent) => {
                        btn.removeEventListener('pointermove', onMove);
                        btn.removeEventListener('pointerup', onUp);
                        btn.removeEventListener('pointercancel', onUp);
                        if (btn.hasPointerCapture(upEvent.pointerId)) {
                            btn.releasePointerCapture(upEvent.pointerId);
                        }
                        if (moved) {
                            this.onStoreChange?.();
                        }
                        this.render();
                    };

                    btn.addEventListener('pointermove', onMove);
                    btn.addEventListener('pointerup', onUp);
                    btn.addEventListener('pointercancel', onUp);
                });

                lane.append(btn);
            }

            this.lanes.append(lane);
        }

        this.updatePlayheadVisuals();
    }

    /**
     * Renders the bottom Keyframe Inspector strip for the currently selected keyframe.
     */
    renderInspector() {
        if (!this.inspector) {
            return;
        }
        const {track, keyframe} = this.getSelectedKeyframe();
        if (!track || !keyframe) {
            this.inspector.hidden = true;
            return;
        }

        this.inspector.hidden = false;
        const propMeta = AnimationEvaluator.getPropertyMeta(track.targetType, track.property);
        if (this.inspectorTitle) {
            this.inspectorTitle.textContent = `${track.targetLabel} · ${propMeta?.label ?? track.property}`;
        }
        if (this.kfTimeInput) {
            this.kfTimeInput.max = String(this.store.getActiveClip()?.duration ?? 600);
            this.kfTimeInput.value = String(keyframe.time);
        }
        if (this.kfEasingSelect) {
            this.kfEasingSelect.value = keyframe.easing;
            this.kfEasingSelect.disabled = propMeta?.kind === 'bool';
        }

        const showBezier = keyframe.easing === 'bezier' && propMeta?.kind !== 'bool';
        if (this.kfBezierHost) {
            this.kfBezierHost.hidden = !showBezier;
        }
        if (showBezier) {
            const b = keyframe.bezier ?? [0.42, 0, 0.58, 1];
            for (const input of this.kfBezierInputs) {
                const idx = Number(input.dataset.bezierIndex);
                input.value = String(b[idx] ?? 0);
            }
            const path = this.kfBezierSvg?.querySelector('path');
            if (path) {
                const x1 = (3 + b[0] * 30).toFixed(1);
                const y1 = (25 - Math.max(-0.2, Math.min(1.2, b[1])) * 22).toFixed(1);
                const x2 = (3 + b[2] * 30).toFixed(1);
                const y2 = (25 - Math.max(-0.2, Math.min(1.2, b[3])) * 22).toFixed(1);
                path.setAttribute('d', `M 3 25 C ${x1} ${y1}, ${x2} ${y2}, 33 3`);
            }
        }

        if (!this.kfValuesHost) {
            return;
        }
        this.kfValuesHost.textContent = '';

        if (propMeta?.kind === 'bool') {
            const label = document.createElement('label');
            label.className = 'editor-animation__inline-field';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = Boolean(keyframe.value);
            checkbox.addEventListener('change', () => {
                this.store.updateKeyframe(track.id, keyframe.id, {value: checkbox.checked});
                this.onStoreChange?.();
                this.applyAtCurrentTime();
            });
            const span = document.createElement('span');
            span.textContent = 'Sichtbar';
            label.append(checkbox, span);
            this.kfValuesHost.append(label);
            return;
        }

        if (propMeta?.kind === 'vec3') {
            const axes = ['X', 'Y', 'Z'];
            const current = Array.isArray(keyframe.value) ? keyframe.value : [0, 0, 0];
            axes.forEach((axis, idx) => {
                const label = document.createElement('label');
                label.className = 'editor-animation__inline-field';
                const span = document.createElement('span');
                span.textContent = axis;
                const input = document.createElement('input');
                input.type = 'number';
                input.className = 'editor-animation__number';
                input.step = 'any';
                input.value = String(current[idx] ?? 0);
                input.addEventListener('change', () => {
                    const next = [...(Array.isArray(keyframe.value) ? keyframe.value : [0, 0, 0])];
                    next[idx] = Number(input.value) || 0;
                    this.store.updateKeyframe(track.id, keyframe.id, {value: next});
                    this.onStoreChange?.();
                    this.applyAtCurrentTime();
                });
                label.append(span, input);
                this.kfValuesHost.append(label);
            });
            return;
        }

        const label = document.createElement('label');
        label.className = 'editor-animation__inline-field';
        const span = document.createElement('span');
        span.textContent = 'Wert';
        const input = document.createElement('input');
        input.type = 'number';
        input.className = 'editor-animation__number';
        if (propMeta?.min !== undefined) {
            input.min = String(propMeta.min);
        }
        if (propMeta?.max !== undefined) {
            input.max = String(propMeta.max);
        }
        input.step = 'any';
        input.value = String(Number(keyframe.value) || 0);
        input.addEventListener('change', () => {
            this.store.updateKeyframe(track.id, keyframe.id, {value: Number(input.value) || 0});
            this.onStoreChange?.();
            this.applyAtCurrentTime();
        });
        label.append(span, input);
        this.kfValuesHost.append(label);
    }

    /**
     * Resolves the currently selected track and keyframe pair.
     * @returns {{track: object | null, keyframe: object | null}}
     */
    getSelectedKeyframe() {
        if (!this.selectedTrackId || !this.selectedKeyframeId) {
            return {track: null, keyframe: null};
        }
        const track = this.store.getTrack(this.selectedTrackId);
        const keyframe = track?.keyframes.find((kf) => kf.id === this.selectedKeyframeId) ?? null;
        return {track, keyframe};
    }

    /**
     * Formats seconds as `MM:SS.ff` timecode.
     * @param {number} seconds Time in seconds.
     * @returns {string}
     */
    formatTime(seconds) {
        const clamped = Math.max(0, Number(seconds) || 0);
        const mins = Math.floor(clamped / 60);
        const secs = clamped % 60;
        return `${String(mins).padStart(2, '0')}:${secs.toFixed(2).padStart(5, '0')}`;
    }

    /**
     * Returns true when focus is inside an editable form control so shortcuts do not hijack typing.
     * @param {EventTarget | null} target Event target element.
     * @returns {boolean}
     */
    isTextInputFocused(target) {
        if (!(target instanceof HTMLElement)) {
            return false;
        }
        const tag = target.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    }

    /**
     * Stops active playback timers during editor disposal.
     */
    dispose() {
        this.pause();
    }

}
