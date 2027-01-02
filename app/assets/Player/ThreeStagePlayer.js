import {Vector3} from 'three';
import {AnimationEvaluator} from '../Controller/Editor/Animation/AnimationEvaluator.js';
import {AnimationStore} from '../Controller/Editor/Animation/AnimationStore.js';
import {SceneGroups} from '../Controller/Editor/Data/SceneGroups.js';
import {SceneObjects} from '../Controller/Editor/Data/SceneObjects.js';
import {DefaultOrbitControls} from '../Controller/Editor/Scenes/DefaultOrbitControls.js';
import {EmptyScene} from '../Controller/Editor/Scenes/EmptyScene.js';
import {ScriptRuntime} from '../Controller/Editor/Scripting/ScriptRuntime.js';
import {ScriptStore} from '../Controller/Editor/Scripting/ScriptStore.js';
import {Terrain} from '../Controller/Editor/Terrain/Terrain.js';
import {TerrainMaterialCatalog} from '../Controller/Editor/Terrain/TerrainMaterialCatalog.js';
import {TerrainOperations} from '../Controller/Editor/Terrain/TerrainOperations.js';
import {MarkerWorld} from '../Controller/Editor/World/MarkerWorld.js';
import {InteractionController} from './InteractionController.js';
import {PlayerManifestLoader} from './PlayerManifestLoader.js';

/**
 * Lightweight standalone ES6 runtime player for exported ThreeStage single- and multi-scene projects.
 * Renders scenes without any Editor UI or Symfony dependency, supporting optional terrain + PBR splat
 * maps, space backdrops, volumetric nebula clouds, 3D waypoint markers, touch OrbitControls with
 * configurable limits, declarative click interactions, and automatic WebGPU / WebGL 2 fallback.
 */
export class ThreeStagePlayer {

    /**
     * @param {HTMLElement} host Target container element receiving the 3D canvas.
     * @param {object} [options] Player configuration options.
     * @param {string} [options.src] URL to project.json or template.json, or built-in template ID.
     * @param {string | null} [options.scene=null] Optional initial scene ID for multi-scene projects.
     * @param {boolean | {
     *   enableRotate?: boolean,
     *   enablePan?: boolean,
     *   enableZoom?: boolean,
     *   minDistance?: number,
     *   maxDistance?: number,
     *   minPolarAngle?: number,
     *   maxPolarAngle?: number,
     *   damping?: boolean
     * }} [options.controls=true] OrbitControls configuration.
     * @param {boolean} [options.interactive=true] Enables click/tap raycast interactions.
     * @param {boolean} [options.autoResize=true] Tracks container resizes via ResizeObserver.
     * @param {boolean} [options.forceWebGL=false] Forces WebGL 2 backend instead of probing WebGPU.
     */
    constructor(host, options = {}) {
        if (!host) {
            throw new Error('ThreeStagePlayer benötigt ein Ziel-DOM-Element.');
        }
        this.host = host;
        this.options = {
            controls: true,
            interactive: true,
            autoResize: true,
            forceWebGL: false,
            idleFps: 30,
            scene: null,
            ...options
        };

        this.lifecycle = new AbortController();
        this.manifestLoader = new PlayerManifestLoader();
        this.terrainManager = new Terrain();
        this.terrainOperations = new TerrainOperations();
        this.objects = new SceneObjects();
        this.animationStore = new AnimationStore();
        this.animationEvaluator = new AnimationEvaluator();
        this.scriptStore = new ScriptStore();
        this.scriptRuntime = null;
        this.lastScriptTick = null;
        this.animationPlayback = {
            playing: false,
            clipId: null,
            time: 0,
            loop: true,
            lastTick: null
        };

        this.scene = null;
        this.controls = null;
        this.groups = null;
        this.markers = null;
        this.interactions = null;
        this.resizeObserver = null;
        this.mobile = window.matchMedia('(max-width: 720px)');
        this.frame = null;
        this.idleTimer = null;
        this.lastFrameTime = 0;
        this.lastInteractionTime = 0;
        this.lastCamPos = new Vector3();
        this.lastCamTarget = new Vector3();
        this.loadToken = 0;
        this.project = null;
        this.activeSceneId = null;
        this.scrollProgress = 0;

        if (getComputedStyle(this.host).position === 'static') {
            this.host.style.position = 'relative';
        }
        this.host.style.overflow = this.host.style.overflow || 'hidden';

        if (this.options.src) {
            void this.load(this.options.src, this.options.scene).catch((error) => {
                this.emitError(error);
            });
        }
    }

    /**
     * Lazily initializes the Three.js scene engine, GPU backend, OrbitControls, markers, and interactions.
     * @returns {Promise<'webgpu' | 'webgl2'>}
     */
    async ensureInitialized() {
        if (this.scene?.rendererReady) {
            return this.scene.renderBackend ?? 'webgl2';
        }
        const {signal} = this.lifecycle;
        const scene = new EmptyScene(this.host);
        this.scene = scene;

        const backend = await scene.initRenderer({forceWebGL: Boolean(this.options.forceWebGL)});
        signal.throwIfAborted();

        const canvas = scene.renderer.domElement;
        canvas.style.display = 'block';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.touchAction = 'none';

        this.groups = new SceneGroups(scene.scene);
        this.markers = new MarkerWorld(scene.scene, this.groups);
        this.scriptRuntime = new ScriptRuntime({
            host: this.host,
            getSceneContext: () => ({
                sceneId: this.activeSceneId,
                scene: this.scene,
                controls: this.controls,
                groups: this.groups,
                markers: this.markers
            }),
            onPlayAnimation: (clip, opts) => this.playAnimation(clip, opts),
            onPauseAnimation: () => this.pauseAnimation(),
            onStopAnimation: () => this.stopAnimation(),
            onSetAnimationTime: (seconds, clip) => this.setAnimationTime(seconds, clip),
            onSwitchScene: (targetSceneId) => this.switchScene(targetSceneId),
            onSetCameraPose: (pos, target) => this.setCameraPose(pos, target),
            onSceneMutated: () => this.schedule()
        });

        if (this.options.controls !== false) {
            this.controls = new DefaultOrbitControls(scene.camera, canvas, this.handleControlChange).setOrbitControls();
            this.applyControlOptions(this.options.controls);
            this.controls.addEventListener('start', this.markInteractive);
            this.controls.addEventListener('end', this.markInteractive);
        }

        if (this.options.interactive !== false) {
            this.interactions = new InteractionController({
                host: this.host,
                canvas,
                getScene: () => this.scene,
                getMarkers: () => this.markers,
                onSceneSwitch: (targetSceneId) => this.switchScene(targetSceneId),
                onObjectClick: (hit) => {
                    this.scriptRuntime?.dispatchClick(hit);
                },
                signal
            });
        }

        if (this.options.autoResize !== false && typeof ResizeObserver !== 'undefined') {
            this.resizeObserver = new ResizeObserver(this.schedule);
            this.resizeObserver.observe(this.host);
        }

        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && this.scene?.hasActiveAnimation) {
                this.schedule();
            }
        }, {signal});

        this.host.dataset.threestageBackend = backend;
        return backend;
    }

    /**
     * Applies optional camera control limits (e.g. min/max zoom & polar angle bounds for strategy maps).
     * @param {boolean | object} config Control configuration object.
     */
    applyControlOptions(config) {
        if (!this.controls || !config || typeof config !== 'object') {
            return;
        }
        if (typeof config.enableRotate === 'boolean') {
            this.controls.enableRotate = config.enableRotate;
        }
        if (typeof config.enablePan === 'boolean') {
            this.controls.enablePan = config.enablePan;
        }
        if (typeof config.enableZoom === 'boolean') {
            this.controls.enableZoom = config.enableZoom;
        }
        if (Number.isFinite(config.minDistance)) {
            this.controls.minDistance = config.minDistance;
        }
        if (Number.isFinite(config.maxDistance)) {
            this.controls.maxDistance = config.maxDistance;
        }
        if (Number.isFinite(config.minPolarAngle)) {
            this.controls.minPolarAngle = config.minPolarAngle;
        }
        if (Number.isFinite(config.maxPolarAngle)) {
            this.controls.maxPolarAngle = config.maxPolarAngle;
        }
        if (typeof config.damping === 'boolean') {
            this.controls.enableDamping = config.damping;
        }
        this.controls.update();
    }

    /**
     * Loads a ThreeStage project.json, template.json, or built-in template ID into the player.
     * @param {string} src Source URL or template ID.
     * @param {string | null} [initialSceneId=null] Optional scene ID override for multi-scene projects.
     * @returns {Promise<{projectId: string, sceneId: string, backend: string}>}
     */
    async load(src, initialSceneId = null) {
        const token = ++this.loadToken;
        const isCurrent = () => !this.lifecycle.signal.aborted && token === this.loadToken;
        const backend = await this.ensureInitialized();
        if (!isCurrent()) {
            return null;
        }

        const descriptor = await this.manifestLoader.resolveSource(src, this.lifecycle.signal);
        if (!isCurrent()) {
            return null;
        }

        this.project = descriptor;
        const targetId = initialSceneId && descriptor.scenes.some((entry) => entry.id === initialSceneId)
            ? initialSceneId
            : descriptor.startSceneId;
        await this.activateSceneEntry(targetId, isCurrent, true);
        if (!isCurrent()) {
            return null;
        }

        this.host.dataset.threestageReady = 'true';
        const detail = {
            projectId: descriptor.id,
            projectName: descriptor.name,
            sceneId: this.activeSceneId,
            scenes: this.getScenes(),
            backend
        };
        this.host.dispatchEvent(new CustomEvent('threestage:ready', {
            bubbles: true,
            composed: true,
            detail
        }));
        return {projectId: descriptor.id, sceneId: this.activeSceneId, backend};
    }

    /**
     * Loads the temporary project currently saved by the ThreeStage Editor in localStorage.
     * @param {string | null} [initialSceneId=null] Optional scene ID override.
     * @returns {Promise<{projectId: string, sceneId: string, backend: string} | null>}
     */
    async loadTempProject(initialSceneId = null) {
        const descriptor = this.manifestLoader.readTempProject();
        if (!descriptor) {
            throw new Error('Kein temporär gespeichertes Projekt im Browser gefunden.');
        }
        return this.loadProjectDescriptor(descriptor, initialSceneId);
    }

    /**
     * Loads an in-memory editor project document directly (used by the inline Editor Runtime-Player tab).
     * @param {object} document Serialized single- or multi-scene project document.
     * @param {string | null} [initialSceneId=null] Optional scene ID override.
     * @returns {Promise<{projectId: string, sceneId: string, backend: string} | null>}
     */
    async loadDocument(document, initialSceneId = null) {
        const descriptor = this.manifestLoader.parseProjectDocument(document);
        if (!descriptor) {
            throw new Error('Das Projektdokument konnte nicht für den Runtime-Player gelesen werden.');
        }
        return this.loadProjectDescriptor(descriptor, initialSceneId);
    }

    /**
     * Installs a normalized project descriptor (temp or in-memory) and emits `threestage:ready`.
     * @param {object} descriptor Normalized descriptor from PlayerManifestLoader.
     * @param {string | null} [initialSceneId=null] Optional initial scene ID.
     * @returns {Promise<{projectId: string, sceneId: string, backend: string} | null>}
     */
    async loadProjectDescriptor(descriptor, initialSceneId = null) {
        const token = ++this.loadToken;
        const isCurrent = () => !this.lifecycle.signal.aborted && token === this.loadToken;
        const backend = await this.ensureInitialized();
        if (!isCurrent()) {
            return null;
        }

        this.project = descriptor;
        const targetId = initialSceneId && descriptor.scenes.some((entry) => entry.id === initialSceneId)
            ? initialSceneId
            : descriptor.startSceneId;
        await this.activateSceneEntry(targetId, isCurrent, true);
        if (!isCurrent()) {
            return null;
        }

        this.host.dataset.threestageReady = 'true';
        this.host.dispatchEvent(new CustomEvent('threestage:ready', {
            bubbles: true,
            composed: true,
            detail: {
                projectId: descriptor.id,
                projectName: descriptor.name,
                sceneId: this.activeSceneId,
                scenes: this.getScenes(),
                backend
            }
        }));
        return {projectId: descriptor.id, sceneId: this.activeSceneId, backend};
    }

    /**
     * Switches to another scene inside an active multi-scene project (callable via API or `scene` click action).
     * @param {string} sceneId Target scene identifier (or scene name fallback).
     * @returns {Promise<boolean>}
     */
    async switchScene(sceneId) {
        if (!this.project?.scenes?.length) {
            return false;
        }
        const match = this.project.scenes.find((entry) => entry.id === sceneId)
            ?? this.project.scenes.find((entry) => entry.name.toLowerCase() === String(sceneId ?? '').toLowerCase());
        if (!match) {
            return false;
        }
        const token = ++this.loadToken;
        const isCurrent = () => !this.lifecycle.signal.aborted && token === this.loadToken;
        await this.activateSceneEntry(match.id, isCurrent, false);
        return isCurrent();
    }

    /**
     * Installs one resolved scene entry (URL manifest or temporary editor snapshot) into the live renderer.
     * @param {string} sceneId Scene identifier within `this.project.scenes`.
     * @param {() => boolean} isCurrent Guard preventing stale overlapping loads.
     * @param {boolean} isInitial Whether this is the initial project load.
     */
    async activateSceneEntry(sceneId, isCurrent, isInitial) {
        const entry = this.project?.scenes?.find((item) => item.id === sceneId);
        if (!entry || !this.scene) {
            return;
        }

        this.scriptRuntime?.stop();
        this.lastScriptTick = null;
        this.stopAnimation();

        let editorData = null;
        if (this.project.kind === 'temp') {
            const loaded = await this.scene.loadTemplate(entry.templateId || 'empty', isCurrent);
            if (!loaded || !isCurrent()) {
                return;
            }
            if (entry.snapshot) {
                const terrainMaterial = entry.snapshot.editor?.terrainMaterial ?? null;
                if (terrainMaterial?.presetId && this.scene.terrain) {
                    const currentPreset = TerrainMaterialCatalog.getController(this.scene.terrain)?.presetId ?? 'default';
                    if (currentPreset !== terrainMaterial.presetId) {
                        await this.scene.applyTerrainMaterialPreset(terrainMaterial.presetId);
                        if (!isCurrent()) {
                            return;
                        }
                    }
                }
                const applied = await this.scene.applyProject(entry.snapshot, isCurrent);
                if (!applied || !isCurrent()) {
                    return;
                }
                editorData = entry.snapshot.editor ?? null;
            } else {
                editorData = loaded.editorData ?? null;
            }
        } else {
            const loaded = await this.scene.loadTemplateUrl(entry.templateUrl, isCurrent);
            if (!loaded || !isCurrent()) {
                return;
            }
            editorData = loaded.editorData ?? null;
        }

        await this.applySceneExtras(editorData, isCurrent);
        if (!isCurrent()) {
            return;
        }

        this.activeSceneId = entry.id;
        this.host.dataset.threestageScene = entry.id;
        this.applyProjectCamera();
        this.startAutoplayAnimation();
        this.startSceneScripts();
        await this.startBridgeModule(isCurrent);
        if (!isCurrent()) {
            return;
        }
        this.applyScrollFade();
        this.schedule();

        if (!isInitial) {
            this.host.dispatchEvent(new CustomEvent('threestage:scenechange', {
                bubbles: true,
                composed: true,
                detail: {
                    sceneId: entry.id,
                    sceneName: entry.name
                }
            }));
        }
    }

    /**
     * Applies optional custom groups, waypoint markers, procedural terrain operations, and PBR splat maps.
     * @param {object | null} editorData Validated editor metadata payload.
     * @param {() => boolean} isCurrent Cancellation guard.
     */
    async applySceneExtras(editorData, isCurrent) {
        const groups = editorData ? this.groups.readSceneGroups(editorData) : [];
        const records = editorData ? this.objects.readSceneObjects(editorData) : [];
        const operations = editorData ? this.terrainOperations.readTerrainOperations(editorData) : [];

        this.groups.replace(groups);
        this.objects.replace(records);
        this.terrainOperations.replace(operations);

        if (this.scene.terrain) {
            this.terrainManager.updateTerrain(this.scene.terrain, this.terrainOperations.records.values());
            this.scene.conformToTerrain();
            if (editorData?.terrainMaterial && isCurrent()) {
                await this.scene.restoreTerrainMaterial(editorData.terrainMaterial);
            }
        }

        if (isCurrent()) {
            this.markers.update(this.objects.records);
            this.animationStore.loadFromDocument(editorData?.animation);
            this.scriptStore.loadFromDocument(editorData?.scripts);
        }
    }

    /**
     * Compiles and starts all enabled scripts attached to the active scene.
     */
    startSceneScripts() {
        this.lastScriptTick = null;
        if (!this.scriptRuntime || !this.scriptStore.hasRunnableScripts()) {
            this.scriptRuntime?.stop();
            return;
        }
        this.scriptRuntime.start(this.scriptStore.listScripts());
        if (this.scriptRuntime.hasUpdateLoop) {
            this.lastScriptTick = performance.now();
            this.schedule();
        }
    }

    /**
     * Loads and starts the external ES6 entry module when the project is connected via Project Bridge
     * (live from `/editor/bridge/projects/...` or offline from `bridge/src/main.js` inside exported APKs).
     * @param {() => boolean} isCurrent Cancellation guard.
     * @returns {Promise<void>}
     */
    async startBridgeModule(isCurrent) {
        const bridge = this.project?.bridge;
        if (!bridge?.entryModuleUrl || !this.scriptRuntime) {
            return;
        }
        await this.scriptRuntime.startExternalModule(
            bridge.entryModuleUrl,
            bridge.name || bridge.slug || 'Bridge',
            isCurrent
        );
        if (isCurrent() && this.scriptRuntime.hasUpdateLoop) {
            this.lastScriptTick = performance.now();
            this.schedule();
        }
    }

    /**
     * Lists metadata for all scripts stored in the active scene.
     * @returns {Array<{id: string, name: string, enabled: boolean, targetType: string, targetLabel: string}>}
     */
    getScripts() {
        return this.scriptStore.listScripts().map(({id, name, enabled, targetType, targetLabel}) => ({
            id, name, enabled, targetType, targetLabel
        }));
    }

    /**
     * Automatically starts the first animation clip marked with `autoplay: true` and at least one keyframe.
     */
    startAutoplayAnimation() {
        this.stopAnimation();
        const clip = this.animationStore.listClips().find(
            (entry) => entry.autoplay && entry.tracks.some((track) => track.enabled && track.keyframes.length > 0)
        );
        if (clip) {
            this.playAnimation(clip.id, {loop: clip.loop, reset: true});
        }
    }

    /**
     * Starts playback of a named or active keyframe animation clip (callable via API or Scripts).
     * @param {string | null} [clipIdOrName=null] Optional clip ID or name; defaults to active clip.
     * @param {{loop?: boolean, reset?: boolean}} [options] Playback overrides.
     * @returns {boolean} True when a clip with tracks was started.
     */
    playAnimation(clipIdOrName = null, options = {}) {
        const clip = this.animationStore.getClip(clipIdOrName);
        if (!clip || !clip.tracks.some((track) => track.enabled && track.keyframes.length > 0)) {
            return false;
        }
        const reset = options.reset !== false || this.animationPlayback.clipId !== clip.id;
        this.animationPlayback.clipId = clip.id;
        this.animationPlayback.loop = typeof options.loop === 'boolean' ? options.loop : clip.loop;
        if (reset) {
            this.animationPlayback.time = 0;
        }
        this.animationPlayback.playing = true;
        this.animationPlayback.lastTick = performance.now();
        this.evaluateActiveAnimation();
        this.schedule();
        return true;
    }

    /**
     * Pauses active keyframe animation playback without resetting the timestamp.
     */
    pauseAnimation() {
        this.animationPlayback.playing = false;
        this.animationPlayback.lastTick = null;
    }

    /**
     * Stops active keyframe animation playback and resets playback time to 0.
     */
    stopAnimation() {
        this.animationPlayback.playing = false;
        this.animationPlayback.time = 0;
        this.animationPlayback.lastTick = null;
    }

    /**
     * Seeks an animation clip to an explicit timestamp (seconds) and evaluates it immediately.
     * @param {number} seconds Target timestamp in seconds.
     * @param {string | null} [clipIdOrName=null] Optional clip ID or name override.
     */
    setAnimationTime(seconds, clipIdOrName = null) {
        const clip = this.animationStore.getClip(clipIdOrName ?? this.animationPlayback.clipId);
        if (!clip) {
            return;
        }
        this.animationPlayback.clipId = clip.id;
        this.animationPlayback.time = Math.max(0, Math.min(clip.duration, Number(seconds) || 0));
        this.evaluateActiveAnimation();
        this.schedule();
    }

    /**
     * Lists metadata for all animation clips available in the active scene.
     * @returns {Array<{id: string, name: string, duration: number, fps: number, loop: boolean, autoplay: boolean}>}
     */
    getAnimations() {
        return this.animationStore.listClips().map(({id, name, duration, fps, loop, autoplay}) => ({
            id, name, duration, fps, loop, autoplay
        }));
    }

    /**
     * Advances active keyframe playback by elapsed wall time and applies evaluated track values.
     * @param {number} now Current `requestAnimationFrame` timestamp in milliseconds.
     * @returns {boolean} True while playback remains active.
     */
    stepAnimation(now) {
        if (!this.animationPlayback.playing) {
            return false;
        }
        const clip = this.animationStore.getClip(this.animationPlayback.clipId);
        if (!clip) {
            this.stopAnimation();
            return false;
        }
        const prev = this.animationPlayback.lastTick ?? now;
        const dt = Math.max(0, Math.min(0.1, (now - prev) / 1000));
        this.animationPlayback.lastTick = now;

        let nextTime = this.animationPlayback.time + dt;
        if (nextTime >= clip.duration) {
            if (this.animationPlayback.loop) {
                nextTime = clip.duration > 0 ? nextTime % clip.duration : 0;
            } else {
                this.animationPlayback.time = clip.duration;
                this.evaluateActiveAnimation();
                this.animationPlayback.playing = false;
                return false;
            }
        }
        this.animationPlayback.time = nextTime;
        this.evaluateActiveAnimation();
        return true;
    }

    /**
     * Applies the active animation clip at its current playback timestamp to the live 3D scene.
     */
    evaluateActiveAnimation() {
        const clip = this.animationStore.getClip(this.animationPlayback.clipId);
        if (!clip || !this.scene) {
            return;
        }
        this.animationEvaluator.applyClipAtTime(clip, this.animationPlayback.time, {
            scene: this.scene,
            controls: this.controls,
            groups: this.groups,
            markers: this.markers
        });
    }

    /**
     * Syncs camera position, lookAt target, and projection overrides from the loaded scene camera.
     */
    applyProjectCamera() {
        const saved = this.scene?.projectCamera;
        if (!saved) {
            return;
        }
        const cam = this.scene.camera.object;
        cam.position.fromArray(saved.position);
        const target = new Vector3().fromArray(saved.target);
        if (this.controls) {
            this.controls.target.copy(target);
            const explicitMax = typeof this.options.controls === 'object' && Number.isFinite(this.options.controls?.maxDistance);
            if (!explicitMax) {
                const distance = cam.position.distanceTo(target);
                this.controls.maxDistance = Math.max(90, distance * 2.8);
            }
            this.controls.update();
        } else {
            cam.lookAt(target);
        }
        this.scene.camera.target.copy(target);
    }

    /**
     * Updates the camera pose programmatically (e.g. for scripted cutscenes or scroll storytelling).
     * @param {number[] | Vector3} position Target camera position `[x, y, z]`.
     * @param {number[] | Vector3} [target] Optional lookAt target `[x, y, z]`.
     */
    setCameraPose(position, target = null) {
        if (!this.scene) {
            return;
        }
        const cam = this.scene.camera.object;
        if (Array.isArray(position)) {
            cam.position.fromArray(position);
        } else if (position?.isVector3) {
            cam.position.copy(position);
        }
        if (target) {
            const vec = Array.isArray(target) ? new Vector3().fromArray(target) : target;
            this.scene.camera.target.copy(vec);
            if (this.controls) {
                this.controls.target.copy(vec);
                this.controls.update();
            } else {
                cam.lookAt(vec);
            }
        }
        this.schedule();
    }

    /**
     * Applies a normalized scroll progress (`0..1`) to fade 3D waypoint markers smoothly during scroll storytelling.
     * @param {number} progress Normalized scroll value between 0 and 1.
     */
    setScrollProgress(progress) {
        this.scrollProgress = Math.max(0, Math.min(1, Number(progress) || 0));
        this.applyScrollFade();
        this.schedule();
    }

    /**
     * Updates marker visibility/opacity according to optional `options.scrollFade` bounds.
     */
    applyScrollFade() {
        const fade = this.options.scrollFade;
        if (!fade || !this.markers) {
            return;
        }
        const start = Number.isFinite(fade.start) ? fade.start : 0;
        const end = Number.isFinite(fade.end) ? fade.end : 1;
        const span = Math.max(0.0001, end - start);
        const factor = 1 - Math.max(0, Math.min(1, (this.scrollProgress - start) / span));
        for (const node of this.markers.nodes.values()) {
            node.root.visible = factor > 0.02;
            node.root.traverse((child) => {
                if (child.isMesh && child.material && 'opacity' in child.material) {
                    child.material.transparent = true;
                    child.material.opacity = factor;
                }
            });
        }
    }

    /**
     * Returns metadata for all scenes available in the loaded project.
     * @returns {Array<{id: string, name: string, terrainType: string}>}
     */
    getScenes() {
        return (this.project?.scenes ?? []).map(({id, name, terrainType}) => ({id, name, terrainType}));
    }

    /**
     * Returns the identifier of the currently active scene.
     * @returns {string | null}
     */
    getActiveSceneId() {
        return this.activeSceneId;
    }

    /**
     * Returns the active rendering backend (`'webgpu'` or `'webgl2'`).
     * @returns {'webgpu' | 'webgl2' | null}
     */
    getBackend() {
        return this.scene?.renderBackend ?? null;
    }

    /**
     * Marks recent user camera interaction so rendering stays at full monitor refresh rate while moving.
     */
    markInteractive = () => {
        this.lastInteractionTime = performance.now();
        this.schedule();
    };

    /**
     * Handles OrbitControls change events while preventing endless damping reschedule loops.
     */
    handleControlChange = () => {
        this.lastInteractionTime = performance.now();
        this.schedule();
    };

    /**
     * Schedules a render frame. Uses full refresh rate during camera movement/damping and throttles
     * passive ambient animations (wind, planet orbits) to `idleFps` (default 30 FPS) to keep GPU load low.
     */
    schedule = () => {
        if (this.lifecycle.signal.aborted || this.frame !== null) {
            return;
        }
        if (this.idleTimer !== null) {
            window.clearTimeout(this.idleTimer);
            this.idleTimer = null;
        }
        this.frame = requestAnimationFrame((time) => {
            this.frame = null;
            const animationActive = this.stepAnimation(time);
            let scriptActive = false;
            if (this.scriptRuntime?.hasUpdateLoop) {
                const prev = this.lastScriptTick ?? time;
                const dt = Math.max(0, Math.min(0.1, (time - prev) / 1000));
                this.lastScriptTick = time;
                scriptActive = this.scriptRuntime.update(dt);
            }
            this.scene?.updateAnimation?.(time * 0.001);

            let dampingMoving = false;
            if (this.controls?.enableDamping && this.scene?.camera?.object) {
                const cam = this.scene.camera.object;
                this.lastCamPos.copy(cam.position);
                this.lastCamTarget.copy(this.controls.target);
                this.controls.removeEventListener('change', this.handleControlChange);
                this.controls.update();
                this.controls.addEventListener('change', this.handleControlChange);
                dampingMoving = cam.position.distanceToSquared(this.lastCamPos) > 1e-7
                    || this.controls.target.distanceToSquared(this.lastCamTarget) > 1e-7;
            }

            this.lastFrameTime = time;
            this.renderFrame();

            if (document.hidden || this.lifecycle.signal.aborted) {
                return;
            }
            if (dampingMoving || animationActive || scriptActive) {
                this.schedule();
            } else if (this.scene?.hasActiveAnimation) {
                const idleFps = Math.max(5, Math.min(60, Number(this.options.idleFps) || 30));
                const activeWindow = (performance.now() - this.lastInteractionTime) < 1200;
                if (activeWindow || idleFps >= 58) {
                    this.schedule();
                } else {
                    const delayMs = Math.max(16, Math.round(1000 / idleFps));
                    this.idleTimer = window.setTimeout(() => {
                        this.idleTimer = null;
                        this.schedule();
                    }, delayMs);
                }
            }
        });
    };

    /**
     * Resizes the renderer if needed, updates camera-facing markers, and renders the active scene.
     */
    renderFrame() {
        if (!this.scene?.rendererReady) {
            return;
        }
        const {clientWidth: width, clientHeight: height} = this.host;
        if (width <= 0 || height <= 0) {
            return;
        }
        this.scene.resize(width, height, this.mobile.matches);
        this.markers?.orientToCamera(this.scene.camera.object);
        this.scene.render();
    }

    /**
     * Dispatches a structured `threestage:error` event on the host element.
     * @param {unknown} error Caught runtime or loading error.
     */
    emitError(error) {
        if (this.lifecycle.signal.aborted) {
            return;
        }
        const message = error instanceof Error ? error.message : String(error);
        this.host.dispatchEvent(new CustomEvent('threestage:error', {
            bubbles: true,
            composed: true,
            detail: {error, message}
        }));
    }

    /**
     * Releases all GPU buffers, listeners, controls, and DOM overlays.
     */
    dispose() {
        this.stopAnimation();
        this.scriptRuntime?.dispose();
        this.scriptRuntime = null;
        this.lifecycle.abort();
        if (this.frame !== null) {
            cancelAnimationFrame(this.frame);
            this.frame = null;
        }
        if (this.idleTimer !== null) {
            window.clearTimeout(this.idleTimer);
            this.idleTimer = null;
        }
        this.resizeObserver?.disconnect();
        this.resizeObserver = null;
        this.interactions?.dispose();
        this.interactions = null;
        this.controls?.removeEventListener('change', this.handleControlChange);
        this.controls?.removeEventListener('start', this.markInteractive);
        this.controls?.removeEventListener('end', this.markInteractive);
        this.controls?.dispose();
        this.controls = null;
        this.markers?.dispose();
        this.markers = null;
        this.groups?.dispose();
        this.groups = null;
        this.scene?.dispose();
        this.scene = null;
        delete this.host.dataset.threestageReady;
        delete this.host.dataset.threestageBackend;
        delete this.host.dataset.threestageScene;
    }

}
