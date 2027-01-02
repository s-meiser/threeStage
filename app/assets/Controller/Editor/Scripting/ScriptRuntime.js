import {
    AdditiveBlending,
    AmbientLight,
    BackSide,
    Box3,
    BufferGeometry,
    CanvasTexture,
    CircleGeometry,
    Color,
    CylinderGeometry,
    DirectionalLight,
    DoubleSide,
    Euler,
    Float32BufferAttribute,
    FrontSide,
    Group,
    Line,
    LineBasicMaterial,
    LineLoop,
    LineSegments,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    MOUSE,
    NormalBlending,
    Object3D,
    PlaneGeometry,
    PointLight,
    Quaternion,
    Raycaster,
    RingGeometry,
    SphereGeometry,
    Sprite,
    SpriteMaterial,
    SRGBColorSpace,
    TorusGeometry,
    TOUCH,
    Vector2,
    Vector3
} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {AnimationEvaluator} from '../Animation/AnimationEvaluator.js';
import {ScriptHudOverlay} from './ScriptHudOverlay.js';

const SCRIPT_THREE_HELPERS = Object.freeze({
    AdditiveBlending,
    AmbientLight,
    BackSide,
    Box3,
    BufferGeometry,
    CanvasTexture,
    CircleGeometry,
    Color,
    CylinderGeometry,
    DirectionalLight,
    DoubleSide,
    Euler,
    Float32BufferAttribute,
    FrontSide,
    Group,
    Line,
    LineBasicMaterial,
    LineLoop,
    LineSegments,
    MathUtils,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    MOUSE,
    NormalBlending,
    Object3D,
    PlaneGeometry,
    PointLight,
    Quaternion,
    Raycaster,
    RingGeometry,
    SphereGeometry,
    Sprite,
    SpriteMaterial,
    SRGBColorSpace,
    TorusGeometry,
    TOUCH,
    Vector2,
    Vector3
});

/**
 * Compiles and runs ThreeStage lifecycle scripts (`onStart`, `onUpdate`, `onClick`, `onStop`)
 * with an ergonomic game API (`ctx`) and live HUD overlay (`ctx.ui`).
 * Shared between the Editor Scripting Workspace test-run and the standalone ThreeStagePlayer.
 */
export class ScriptRuntime {

    /**
     * @param {object} options Runtime bindings.
     * @param {HTMLElement} options.host Container receiving the `ctx.ui` HUD overlay.
     * @param {() => object} options.getSceneContext Returns `{scene, controls, groups, markers}`.
     * @param {(clip?: string | null, opts?: object) => boolean} [options.onPlayAnimation] Starts an animation clip.
     * @param {() => void} [options.onPauseAnimation] Pauses active animation.
     * @param {() => void} [options.onStopAnimation] Stops active animation.
     * @param {(seconds: number, clip?: string | null) => void} [options.onSetAnimationTime] Seeks animation.
     * @param {(sceneId: string) => Promise<boolean> | boolean} [options.onSwitchScene] Switches project scene.
     * @param {(position: number[] | Vector3, target?: number[] | Vector3 | null) => void} [options.onSetCameraPose] Sets camera pose.
     * @param {() => void} [options.onSceneMutated] Notifies host renderer to redraw.
     * @param {(level: 'log' | 'warn' | 'error', scriptName: string, message: string) => void} [options.onConsole] Console output sink.
     */
    constructor({
        host,
        getSceneContext,
        onPlayAnimation = () => false,
        onPauseAnimation = () => {},
        onStopAnimation = () => {},
        onSetAnimationTime = () => {},
        onSwitchScene = () => false,
        onSetCameraPose = null,
        onSceneMutated = () => {},
        onConsole = null
    }) {
        this.host = host;
        this.getSceneContext = getSceneContext;
        this.onPlayAnimation = onPlayAnimation;
        this.onPauseAnimation = onPauseAnimation;
        this.onStopAnimation = onStopAnimation;
        this.onSetAnimationTime = onSetAnimationTime;
        this.onSwitchScene = onSwitchScene;
        this.onSetCameraPose = onSetCameraPose;
        this.onSceneMutated = onSceneMutated;
        this.onConsole = onConsole;

        this.evaluator = new AnimationEvaluator();
        this.hud = new ScriptHudOverlay(host);
        this.hudApi = this.hud.createApi();

        this.running = false;
        this.elapsedTime = 0;
        this.sharedState = {};
        /** @type {Array<{record: object, hooks: object, ctx: object, failedUpdate: boolean}>} */
        this.instances = [];
    }

    /**
     * Returns whether at least one active script defines an `onUpdate` hook requiring continuous ticks.
     * @returns {boolean}
     */
    get hasUpdateLoop() {
        return this.running && this.instances.some((entry) => !entry.failedUpdate && typeof entry.hooks.onUpdate === 'function');
    }

    /**
     * Compiles and starts all enabled scripts from `scriptsList`.
     * @param {Array<object>} scriptsList Normalized script records from `ScriptStore`.
     * @returns {{started: number, errors: number}}
     */
    start(scriptsList) {
        this.stop();
        this.sharedState = {};
        this.elapsedTime = 0;

        const runnable = (scriptsList ?? []).filter((script) => script?.enabled && script.code?.trim());
        if (runnable.length === 0) {
            return {started: 0, errors: 0};
        }

        let errors = 0;
        for (const record of runnable) {
            const compiled = this.compileScript(record);
            if (!compiled) {
                errors += 1;
                continue;
            }
            const ctx = this.buildContext(record);
            this.instances.push({
                record,
                hooks: compiled,
                ctx,
                failedUpdate: false
            });
        }

        this.running = this.instances.length > 0;
        for (const entry of this.instances) {
            if (typeof entry.hooks.onStart !== 'function') {
                continue;
            }
            try {
                entry.ctx.time = 0;
                entry.ctx.dt = 0;
                entry.hooks.onStart(entry.ctx);
            } catch (error) {
                errors += 1;
                this.emitConsole('error', entry.record.name, `onStart-Fehler: ${this.formatError(error)}`);
            }
        }
        this.onSceneMutated();
        return {started: this.instances.length, errors};
    }

    /**
     * Dynamically imports and runs an external ES6 module from a connected ThreeStage Project Bridge
     * folder (or bundled `bridge/src/main.js` inside an exported Offline-PWA / Android APK).
     * Cache-busts live `/editor/bridge/` URLs so IDE edits execute immediately upon reload.
     * @param {string} moduleUrl Resolved ES6 module URL.
     * @param {string} [moduleName='Bridge'] Display name used in console logs/errors.
     * @param {() => boolean} [isCurrent] Cancellation guard for async module loading.
     * @returns {Promise<{started: boolean, error?: string}>}
     */
    async startExternalModule(moduleUrl, moduleName = 'Bridge', isCurrent = () => true) {
        if (!moduleUrl) {
            return {started: false};
        }
        const isLiveBridge = moduleUrl.includes('/editor/bridge/projects/');
        const importUrl = isLiveBridge
            ? `${moduleUrl}${moduleUrl.includes('?') ? '&' : '?'}ts=${Date.now()}`
            : moduleUrl;

        try {
            const loaded = await import(/* webpackIgnore: true */ importUrl);
            if (!isCurrent()) {
                return {started: false};
            }
            const source = (loaded?.default && typeof loaded.default === 'object') ? loaded.default : loaded;
            const hooks = {
                onStart: typeof source?.onStart === 'function' ? source.onStart : undefined,
                onUpdate: typeof source?.onUpdate === 'function' ? source.onUpdate : undefined,
                onClick: typeof source?.onClick === 'function' ? source.onClick : undefined,
                onStop: typeof source?.onStop === 'function' ? source.onStop : undefined
            };
            const record = {
                id: `bridge:${moduleName}`,
                name: moduleName,
                enabled: true,
                targetType: 'scene',
                targetId: '',
                targetLabel: 'Aktive Szene'
            };
            const ctx = this.buildContext(record);
            const entry = {record, hooks, ctx, failedUpdate: false};
            this.instances.push(entry);
            this.running = true;

            if (typeof hooks.onStart === 'function') {
                ctx.time = this.elapsedTime;
                ctx.dt = 0;
                await hooks.onStart(ctx);
            }
            this.onSceneMutated();
            return {started: true};
        } catch (error) {
            const message = this.formatError(error);
            this.emitConsole('error', moduleName, `Bridge-Modul konnte nicht geladen werden (${moduleUrl}): ${message}`);
            return {started: false, error: message};
        }
    }

    /**
     * Executes `onUpdate(ctx, dt)` across all running scripts.
     * @param {number} dt Elapsed delta seconds since previous frame.
     * @returns {boolean} True while at least one update loop remains active.
     */
    update(dt) {
        if (!this.running || this.instances.length === 0) {
            return false;
        }
        const safeDt = Math.max(0, Math.min(0.1, Number(dt) || 0));
        this.elapsedTime += safeDt;
        let updatedAny = false;

        for (const entry of this.instances) {
            if (entry.failedUpdate || typeof entry.hooks.onUpdate !== 'function') {
                continue;
            }
            try {
                entry.ctx.time = this.elapsedTime;
                entry.ctx.dt = safeDt;
                entry.hooks.onUpdate(entry.ctx, safeDt);
                updatedAny = true;
            } catch (error) {
                entry.failedUpdate = true;
                this.emitConsole('error', entry.record.name, `onUpdate-Fehler (gestoppt): ${this.formatError(error)}`);
            }
        }

        if (updatedAny) {
            this.getSceneContext()?.scene?.markShadowsDirty?.();
            this.onSceneMutated();
        }
        return this.hasUpdateLoop;
    }

    /**
     * Routes a 3D viewport click/tap hit to matching script `onClick(ctx, hit)` handlers.
     * @param {{object: import('three').Object3D | null, name?: string, markerId?: string | null, point?: Vector3 | null}} hit Click payload.
     * @returns {boolean} True if at least one script handled the click.
     */
    dispatchClick(hit) {
        if (!this.running || this.instances.length === 0) {
            return false;
        }
        let handled = false;
        const payload = {
            object: hit?.object ?? null,
            name: hit?.name || hit?.object?.name || '',
            markerId: hit?.markerId ?? null,
            point: hit?.point ?? null
        };

        for (const entry of this.instances) {
            if (typeof entry.hooks.onClick !== 'function') {
                continue;
            }
            if (entry.record.targetType === 'object' && entry.ctx.target) {
                const clicked = payload.object;
                if (!clicked || !this.isSameOrDescendant(clicked, entry.ctx.target)) {
                    continue;
                }
            }
            try {
                entry.ctx.time = this.elapsedTime;
                entry.hooks.onClick(entry.ctx, payload);
                handled = true;
            } catch (error) {
                this.emitConsole('error', entry.record.name, `onClick-Fehler: ${this.formatError(error)}`);
            }
        }

        if (handled) {
            this.getSceneContext()?.scene?.markShadowsDirty?.();
            this.onSceneMutated();
        }
        return handled;
    }

    /**
     * Stops all running scripts, invokes optional `onStop(ctx)` hooks, and clears the HUD overlay.
     */
    stop() {
        if (this.instances.length > 0) {
            for (const entry of this.instances) {
                if (typeof entry.hooks.onStop === 'function') {
                    try {
                        entry.hooks.onStop(entry.ctx);
                    } catch (error) {
                        this.emitConsole('error', entry.record.name, `onStop-Fehler: ${this.formatError(error)}`);
                    }
                }
            }
        }
        this.running = false;
        this.instances = [];
        this.sharedState = {};
        this.elapsedTime = 0;
        this.hud.clear();
    }

    /**
     * Compiles user script source into lifecycle hook references cleanly.
     * Supports both top-level `function onStart/onUpdate/onClick/onStop` declarations
     * and returning a `{onStart, onUpdate, onClick, onStop}` object.
     * @param {object} record Script record.
     * @returns {{onStart?: Function, onUpdate?: Function, onClick?: Function, onStop?: Function} | null}
     */
    compileScript(record) {
        const wrapper = `"use strict";
const __result = (() => {
${record.code}
return {
    onStart: typeof onStart === 'function' ? onStart : undefined,
    onUpdate: typeof onUpdate === 'function' ? onUpdate : undefined,
    onClick: typeof onClick === 'function' ? onClick : undefined,
    onStop: typeof onStop === 'function' ? onStop : undefined
};
})();
return (__result && typeof __result === 'object') ? __result : {};`;

        try {
            const factory = new Function('THREE', wrapper);
            const hooks = factory(SCRIPT_THREE_HELPERS);
            return hooks && typeof hooks === 'object' ? hooks : {};
        } catch (error) {
            this.emitConsole('error', record.name, `Syntax-/Kompilierungsfehler: ${this.formatError(error)}`);
            return null;
        }
    }

    /**
     * Creates the sandboxed, ergonomic `ctx` API object passed into a script's lifecycle hooks.
     * @param {object} record Script record.
     * @returns {object}
     */
    buildContext(record) {
        const sceneCtx = this.getSceneContext() ?? {};
        const boundTarget = record.targetType === 'object' && record.targetId
            ? this.evaluator.resolveTarget(sceneCtx, 'object', record.targetId)
            : null;

        return {
            THREE: SCRIPT_THREE_HELPERS,
            state: this.sharedState,
            target: boundTarget,
            time: 0,
            dt: 0,
            ui: this.hudApi,
            get sceneId() {
                return sceneCtx.sceneId ?? null;
            },
            get scene() {
                return sceneCtx.scene?.scene ?? null;
            },
            get props() {
                return sceneCtx.scene?.props ?? null;
            },
            get camera() {
                return sceneCtx.scene?.camera?.object ?? null;
            },
            get controls() {
                return sceneCtx.controls ?? null;
            },
            getObject: (nameOrId) => this.findSceneObject(nameOrId),
            listObjects: () => this.listSceneObjects(),
            requestRender: () => this.onSceneMutated(),
            getCameraPose: () => {
                const live = this.getSceneContext();
                const cam = live?.scene?.camera?.object;
                if (!cam) {
                    return null;
                }
                const targetVec = live?.controls?.target ?? live?.scene?.camera?.target ?? new Vector3();
                return {
                    position: cam.position.toArray(),
                    target: targetVec.toArray()
                };
            },
            setCameraPose: (position, target = null) => {
                if (this.onSetCameraPose) {
                    this.onSetCameraPose(position, target);
                    return;
                }
                const live = this.getSceneContext();
                const cam = live?.scene?.camera?.object;
                if (!cam) {
                    return;
                }
                if (Array.isArray(position)) {
                    cam.position.fromArray(position);
                } else if (position?.isVector3) {
                    cam.position.copy(position);
                }
                if (target) {
                    const vec = Array.isArray(target) ? new Vector3().fromArray(target) : target;
                    live.scene.camera.target?.copy(vec);
                    if (live.controls) {
                        live.controls.target.copy(vec);
                        live.controls.update();
                    } else {
                        cam.lookAt(vec);
                    }
                }
                this.onSceneMutated();
            },
            setWind: (patch) => {
                this.getSceneContext()?.scene?.wind?.setConfig?.(patch);
                this.onSceneMutated();
            },
            playAnimation: (clip = null, opts = {}) => this.onPlayAnimation(clip, opts),
            pauseAnimation: () => this.onPauseAnimation(),
            stopAnimation: () => this.onStopAnimation(),
            setAnimationTime: (seconds, clip = null) => this.onSetAnimationTime(seconds, clip),
            switchScene: (sceneIdOrName) => this.onSwitchScene(sceneIdOrName),
            loadModel: (url) => this.loadExternalGlb(url),
            log: (...args) => this.emitConsole('log', record.name, this.stringifyArgs(args)),
            warn: (...args) => this.emitConsole('warn', record.name, this.stringifyArgs(args)),
            error: (...args) => this.emitConsole('error', record.name, this.stringifyArgs(args))
        };
    }

    /**
     * Loads a `.glb`/`.gltf` model URL via Three.js `GLTFLoader` for Bridge game modules.
     * @param {string} url Resolved model URL.
     * @returns {Promise<{scene: import('three').Group, animations: Array<object>}>}
     */
    loadExternalGlb(url) {
        if (!this.gltfLoader) {
            this.gltfLoader = new GLTFLoader();
        }
        return this.gltfLoader.loadAsync(String(url));
    }

    /**
     * Resolves a placed model, custom group, light, or waypoint marker by name or target ID.
     * @param {string} nameOrId Object name or stable target key.
     * @returns {import('three').Object3D | null}
     */
    findSceneObject(nameOrId) {
        const needle = String(nameOrId ?? '').trim();
        if (!needle) {
            return null;
        }
        const live = this.getSceneContext();
        return this.evaluator.resolveTarget(live, 'object', needle)
            ?? this.evaluator.resolveTarget(live, 'light', needle)
            ?? live?.scene?.scene?.getObjectByName(needle)
            ?? null;
    }

    /**
     * Returns all top-level placed 3D model objects in the active scene.
     * @returns {Array<import('three').Object3D>}
     */
    listSceneObjects() {
        const live = this.getSceneContext();
        return [...(live?.scene?.props?.children ?? [])];
    }

    /**
     * Checks whether `candidate` equals `ancestor` or is nested inside it.
     * @param {import('three').Object3D} candidate Clicked node.
     * @param {import('three').Object3D} ancestor Target root.
     * @returns {boolean}
     */
    isSameOrDescendant(candidate, ancestor) {
        let cursor = candidate;
        while (cursor) {
            if (cursor === ancestor) {
                return true;
            }
            cursor = cursor.parent;
        }
        return false;
    }

    /**
     * Formats console arguments into a readable single-line string.
     * @param {unknown[]} args Arguments passed to `ctx.log`/`warn`/`error`.
     * @returns {string}
     */
    stringifyArgs(args) {
        return args.map((item) => {
            if (typeof item === 'string') {
                return item;
            }
            if (item instanceof Error) {
                return item.message;
            }
            try {
                return JSON.stringify(item);
            } catch {
                return String(item);
            }
        }).join(' ');
    }

    /**
     * Extracts a clean readable message from a thrown script error.
     * @param {unknown} error Caught exception.
     * @returns {string}
     */
    formatError(error) {
        return error instanceof Error ? error.message : String(error);
    }

    /**
     * Dispatches a log line to the host console sink (Editor console or browser DevTools).
     * @param {'log' | 'warn' | 'error'} level Severity level.
     * @param {string} scriptName Originating script name.
     * @param {string} message Formatted message.
     */
    emitConsole(level, scriptName, message) {
        if (this.onConsole) {
            this.onConsole(level, scriptName, message);
            return;
        }
        const prefix = `[ThreeStage Script: ${scriptName}]`;
        if (level === 'error') {
            console.error(prefix, message);
        } else if (level === 'warn') {
            console.warn(prefix, message);
        } else {
            console.log(prefix, message);
        }
    }

    /**
     * Stops scripts and removes the HUD overlay DOM cleanly.
     */
    dispose() {
        this.stop();
        this.hud.dispose();
    }

}
