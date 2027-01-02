import {MathUtils, Vector3} from 'three';

/**
 * Property metadata for each animatable target type.
 */
const TARGET_PROPERTIES = {
    object: [
        {key: 'position', label: 'Position (X/Y/Z)', kind: 'vec3', unit: ''},
        {key: 'rotation', label: 'Drehung (° X/Y/Z)', kind: 'vec3', unit: '°'},
        {key: 'scale', label: 'Skalierung (X/Y/Z)', kind: 'vec3', unit: ''},
        {key: 'visible', label: 'Sichtbarkeit', kind: 'bool', unit: ''}
    ],
    camera: [
        {key: 'position', label: 'Position (X/Y/Z)', kind: 'vec3', unit: ''},
        {key: 'target', label: 'Blickziel (X/Y/Z)', kind: 'vec3', unit: ''},
        {key: 'fov', label: 'Sichtwinkel (FOV)', kind: 'number', min: 10, max: 120, step: 0.5, unit: '°'}
    ],
    light: [
        {key: 'intensity', label: 'Lichtintensität', kind: 'number', min: 0, max: 20, step: 0.05, unit: ''},
        {key: 'visible', label: 'Sichtbarkeit', kind: 'bool', unit: ''}
    ],
    wind: [
        {key: 'strength', label: 'Windstärke', kind: 'number', min: 0, max: 5, step: 0.05, unit: ''}
    ]
};

/**
 * Evaluates keyframe animation tracks (Linear, Ease In/Out, Cubic Bezier, Step) and applies them
 * cleanly to a live ThreeStage scene. Shared between the Editor Animation Workspace and the
 * standalone ThreeStagePlayer runtime.
 */
export class AnimationEvaluator {

    /**
     * Returns the supported property definitions for a target type.
     * @param {'object' | 'camera' | 'light' | 'wind'} targetType Target category.
     * @returns {Array<{key: string, label: string, kind: 'vec3' | 'number' | 'bool', unit: string, min?: number, max?: number, step?: number}>}
     */
    static getPropertiesForType(targetType) {
        return TARGET_PROPERTIES[targetType] ?? [];
    }

    /**
     * Returns metadata for a specific target type and property key.
     * @param {string} targetType Target category.
     * @param {string} property Property key.
     * @returns {{key: string, label: string, kind: 'vec3' | 'number' | 'bool', unit: string, min?: number, max?: number, step?: number} | null}
     */
    static getPropertyMeta(targetType, property) {
        return (TARGET_PROPERTIES[targetType] ?? []).find((entry) => entry.key === property) ?? null;
    }

    /**
     * Collects all currently animatable targets in the scene grouped by category.
     * @param {object} context Live scene references (`scene`, `controls`, `groups`, `markers`).
     * @returns {Array<{group: string, targets: Array<{targetType: string, targetId: string, targetLabel: string}>}>}
     */
    collectTargets(context) {
        const {scene, groups = null, markers = null} = context ?? {};
        const sections = [];

        sections.push({
            group: 'Kamera & Umwelt',
            targets: [
                {targetType: 'camera', targetId: 'camera', targetLabel: 'Hauptkamera'},
                {targetType: 'wind', targetId: 'wind', targetLabel: 'Wind (Global)'}
            ]
        });

        const lightTargets = [];
        const seenLightIds = new Set();
        let lightIndex = 0;
        scene?.scene?.traverse((obj) => {
            if (!obj.isLight) {
                return;
            }
            const id = this.getLightTargetId(obj, lightIndex++);
            if (seenLightIds.has(id)) {
                return;
            }
            seenLightIds.add(id);
            lightTargets.push({
                targetType: 'light',
                targetId: id,
                targetLabel: obj.name || `Licht ${lightTargets.length + 1}`
            });
        });
        if (lightTargets.length > 0) {
            sections.push({group: 'Lichter', targets: lightTargets});
        }

        const objectTargets = [];
        const seenObjectIds = new Set();
        const addObjectTarget = (targetId, targetLabel) => {
            if (!targetId || seenObjectIds.has(targetId)) {
                return;
            }
            seenObjectIds.add(targetId);
            objectTargets.push({targetType: 'object', targetId, targetLabel});
        };

        for (const model of scene?.props?.children ?? []) {
            const id = this.getObjectTargetId(model);
            addObjectTarget(id, model.name || id);
        }

        if (groups?.nodes) {
            for (const [groupId, node] of groups.nodes.entries()) {
                const record = groups.records?.get(groupId);
                addObjectTarget(`group:${groupId}`, node?.name || record?.name || `Gruppe ${groupId}`);
                for (const child of node?.children ?? []) {
                    if (child.userData?.projectKey && !child.userData?.isCustomGroup) {
                        const childId = this.getObjectTargetId(child);
                        addObjectTarget(childId, child.name || childId);
                    }
                }
            }
        }

        if (markers?.nodes) {
            for (const [markerId, entry] of markers.nodes.entries()) {
                const badge = entry?.record?.badge ? `#${entry.record.badge} ` : '';
                const name = entry?.record?.name || entry?.record?.title || entry?.record?.label || `Wegmarke ${markerId.slice(0, 6)}`;
                addObjectTarget(`marker:${markerId}`, `Wegmarke: ${badge}${name}`);
            }
        }

        if (objectTargets.length > 0) {
            sections.push({group: 'Objekte, Gruppen & Wegmarken', targets: objectTargets});
        }

        return sections;
    }

    /**
     * Builds a stable identifier for a light object.
     * @param {import('three').Light} light Three.js light node.
     * @param {number} index Traversal index fallback.
     * @returns {string}
     */
    getLightTargetId(light, index = 0) {
        return light.name?.trim() || `light:${light.type}:${index}`;
    }

    /**
     * Builds a stable identifier for a 3D scene object/model/group.
     * @param {import('three').Object3D} object Three.js object.
     * @returns {string}
     */
    getObjectTargetId(object) {
        if (!object) {
            return '';
        }
        if (typeof object.userData?.projectKey === 'string' && object.userData.projectKey.trim()) {
            return `key:${object.userData.projectKey.trim()}`;
        }
        if (typeof object.userData?.customGroupId === 'string') {
            return `group:${object.userData.customGroupId}`;
        }
        if (object.name?.trim()) {
            return `name:${object.name.trim()}`;
        }
        return `uuid:${object.uuid}`;
    }

    /**
     * Resolves a track target against the live Three.js scene graph.
     * @param {object} context Live scene references (`scene`, `controls`, `groups`, `markers`).
     * @param {string} targetType Target category.
     * @param {string} targetId Stable target identifier.
     * @returns {object | null}
     */
    resolveTarget(context, targetType, targetId) {
        const {scene, groups = null, markers = null} = context ?? {};
        if (!scene) {
            return null;
        }
        if (targetType === 'camera') {
            return scene.camera?.object ?? null;
        }
        if (targetType === 'wind') {
            return scene.wind ?? null;
        }
        if (targetType === 'light') {
            let match = null;
            let index = 0;
            scene.scene?.traverse((obj) => {
                if (match || !obj.isLight) {
                    return;
                }
                const id = this.getLightTargetId(obj, index++);
                if (id === targetId || obj.name === targetId) {
                    match = obj;
                }
            });
            return match;
        }
        if (targetType === 'object') {
            if (targetId.startsWith('marker:')) {
                const markerId = targetId.slice('marker:'.length);
                return markers?.getMarkerObject?.(markerId) ?? null;
            }
            if (targetId.startsWith('group:')) {
                const groupId = targetId.slice('group:'.length);
                return groups?.nodes?.get(groupId) ?? null;
            }
            if (targetId.startsWith('key:')) {
                const projectKey = targetId.slice('key:'.length);
                let found = null;
                scene.scene?.traverse((obj) => {
                    if (!found && obj.userData?.projectKey === projectKey) {
                        found = obj;
                    }
                });
                if (found) {
                    return found;
                }
            }
            const cleanName = targetId.startsWith('name:') ? targetId.slice('name:'.length) : targetId;
            for (const model of scene.props?.children ?? []) {
                if (model.name === cleanName || `uuid:${model.uuid}` === targetId) {
                    return model;
                }
            }
            return scene.scene?.getObjectByName(cleanName) ?? null;
        }
        return null;
    }

    /**
     * Reads the current live value of a target property from the scene (used when inserting keyframes).
     * @param {object} context Live scene references.
     * @param {string} targetType Target category.
     * @param {string} targetId Stable target identifier.
     * @param {string} property Property key.
     * @returns {number[] | number | boolean | null}
     */
    captureValue(context, targetType, targetId, property) {
        const {scene, controls = null} = context ?? {};
        const target = this.resolveTarget(context, targetType, targetId);
        if (!target) {
            return null;
        }

        if (targetType === 'camera') {
            if (property === 'position') {
                return [target.position.x, target.position.y, target.position.z];
            }
            if (property === 'target') {
                const lookTarget = controls?.target ?? scene?.camera?.target ?? new Vector3();
                return [lookTarget.x, lookTarget.y, lookTarget.z];
            }
            if (property === 'fov') {
                return Number.isFinite(target.fov) ? target.fov : 45;
            }
            return null;
        }

        if (targetType === 'wind') {
            if (property === 'strength') {
                return Number(target.config?.strength ?? 0);
            }
            return null;
        }

        if (targetType === 'light') {
            if (property === 'intensity') {
                return Number(target.intensity ?? 1);
            }
            if (property === 'visible') {
                return Boolean(target.visible);
            }
            return null;
        }

        if (targetType === 'object') {
            if (property === 'position') {
                return [target.position.x, target.position.y, target.position.z];
            }
            if (property === 'rotation') {
                return [
                    MathUtils.radToDeg(target.rotation.x),
                    MathUtils.radToDeg(target.rotation.y),
                    MathUtils.radToDeg(target.rotation.z)
                ];
            }
            if (property === 'scale') {
                return [target.scale.x, target.scale.y, target.scale.z];
            }
            if (property === 'visible') {
                return Boolean(target.visible);
            }
        }

        return null;
    }

    /**
     * Evaluates a single track at time `t` (seconds) using its keyframe interpolation & easing modes.
     * @param {object} track Normalized track record.
     * @param {number} time Playback time in seconds.
     * @returns {number[] | number | boolean | undefined}
     */
    evaluateTrack(track, time) {
        const keyframes = track?.keyframes;
        if (!Array.isArray(keyframes) || keyframes.length === 0) {
            return undefined;
        }
        if (keyframes.length === 1 || time <= keyframes[0].time) {
            return this.cloneValue(keyframes[0].value);
        }
        const last = keyframes[keyframes.length - 1];
        if (time >= last.time) {
            return this.cloneValue(last.value);
        }

        let leftIndex = 0;
        for (let i = 0; i < keyframes.length - 1; i++) {
            if (time >= keyframes[i].time && time <= keyframes[i + 1].time) {
                leftIndex = i;
                break;
            }
        }

        const from = keyframes[leftIndex];
        const to = keyframes[leftIndex + 1];
        const span = to.time - from.time;
        if (span <= 1e-6 || from.easing === 'step' || typeof from.value === 'boolean') {
            return this.cloneValue(from.value);
        }

        const rawT = Math.max(0, Math.min(1, (time - from.time) / span));
        const easedT = this.applyEasing(rawT, from.easing, from.bezier);

        if (Array.isArray(from.value) && Array.isArray(to.value)) {
            return [
                from.value[0] + (to.value[0] - from.value[0]) * easedT,
                from.value[1] + (to.value[1] - from.value[1]) * easedT,
                from.value[2] + (to.value[2] - from.value[2]) * easedT
            ];
        }
        const startNum = Number(from.value) || 0;
        const endNum = Number(to.value) || 0;
        return startNum + (endNum - startNum) * easedT;
    }

    /**
     * Evaluates and applies all enabled tracks of a clip to the live 3D scene at timestamp `time`.
     * @param {object} clip Active animation clip.
     * @param {number} time Timestamp in seconds.
     * @param {object} context Live scene references (`scene`, `controls`, `groups`, `markers`, `cameraPanel`).
     * @returns {boolean} True when at least one track mutated the scene.
     */
    applyClipAtTime(clip, time, context) {
        if (!clip?.tracks?.length || !context?.scene) {
            return false;
        }
        const {scene, controls = null, cameraPanel = null} = context;
        let mutated = false;
        let cameraTouched = false;
        let shadowsTouched = false;

        for (const track of clip.tracks) {
            if (!track.enabled || !track.keyframes?.length) {
                continue;
            }
            const value = this.evaluateTrack(track, time);
            if (value === undefined) {
                continue;
            }
            const target = this.resolveTarget(context, track.targetType, track.targetId);
            if (!target) {
                continue;
            }

            if (track.targetType === 'camera') {
                if (track.property === 'position' && Array.isArray(value)) {
                    target.position.set(value[0], value[1], value[2]);
                    cameraTouched = true;
                    mutated = true;
                } else if (track.property === 'target' && Array.isArray(value)) {
                    scene.camera?.target?.set(value[0], value[1], value[2]);
                    controls?.target?.set(value[0], value[1], value[2]);
                    cameraTouched = true;
                    mutated = true;
                } else if (track.property === 'fov') {
                    const nextFov = Math.max(10, Math.min(120, Number(value) || 45));
                    if (Math.abs((target.fov ?? 45) - nextFov) > 1e-4) {
                        target.fov = nextFov;
                        target.updateProjectionMatrix();
                        if (cameraPanel?.projectionOverrides) {
                            cameraPanel.projectionOverrides.fov = nextFov;
                        }
                        cameraTouched = true;
                        mutated = true;
                    }
                }
            } else if (track.targetType === 'wind') {
                if (track.property === 'strength') {
                    const strength = Math.max(0, Number(value) || 0);
                    target.setConfig?.({
                        enabled: strength > 0.001,
                        strength
                    });
                    mutated = true;
                }
            } else if (track.targetType === 'light') {
                if (track.property === 'intensity') {
                    target.intensity = Math.max(0, Number(value) || 0);
                    shadowsTouched = true;
                    mutated = true;
                } else if (track.property === 'visible') {
                    target.visible = Boolean(value);
                    shadowsTouched = true;
                    mutated = true;
                }
            } else if (track.targetType === 'object') {
                if (track.property === 'position' && Array.isArray(value)) {
                    target.position.set(value[0], value[1], value[2]);
                    shadowsTouched = true;
                    mutated = true;
                } else if (track.property === 'rotation' && Array.isArray(value)) {
                    target.rotation.set(
                        MathUtils.degToRad(value[0]),
                        MathUtils.degToRad(value[1]),
                        MathUtils.degToRad(value[2])
                    );
                    shadowsTouched = true;
                    mutated = true;
                } else if (track.property === 'scale' && Array.isArray(value)) {
                    target.scale.set(
                        Math.max(0.0001, value[0]),
                        Math.max(0.0001, value[1]),
                        Math.max(0.0001, value[2])
                    );
                    shadowsTouched = true;
                    mutated = true;
                } else if (track.property === 'visible') {
                    target.visible = Boolean(value);
                    shadowsTouched = true;
                    mutated = true;
                }
            }
        }

        if (cameraTouched) {
            if (controls) {
                controls.update();
            } else if (scene.camera?.object && scene.camera?.target) {
                scene.camera.object.lookAt(scene.camera.target);
            }
        }
        if (shadowsTouched) {
            scene.markShadowsDirty?.();
        }
        return mutated;
    }

    /**
     * Evaluates an easing function for normalized progress `t` in `[0, 1]`.
     * @param {number} t Normalized segment progress.
     * @param {string} easing Easing mode name.
     * @param {number[]} [bezier] Control points `[x1, y1, x2, y2]` for cubic-bezier.
     * @returns {number}
     */
    applyEasing(t, easing, bezier = [0.42, 0, 0.58, 1]) {
        switch (easing) {
            case 'linear':
                return t;
            case 'easeIn':
                return t * t * t;
            case 'easeOut':
                return 1 - ((1 - t) ** 3);
            case 'easeInOut':
                return t < 0.5
                    ? 4 * t * t * t
                    : 1 - (((-2 * t + 2) ** 3) / 2);
            case 'bezier':
                return this.solveCubicBezier(t, bezier[0], bezier[1], bezier[2], bezier[3]);
            case 'step':
                return 0;
            default:
                return t;
        }
    }

    /**
     * Evaluates a 1D CSS-style cubic-bezier timing curve `cubic-bezier(x1, y1, x2, y2)`.
     * Solves `x(u) = t` via Newton-Raphson with binary search fallback, then returns `y(u)`.
     * @param {number} t Target x progress in `[0, 1]`.
     * @param {number} x1 Control point 1 X.
     * @param {number} y1 Control point 1 Y.
     * @param {number} x2 Control point 2 X.
     * @param {number} y2 Control point 2 Y.
     * @returns {number}
     */
    solveCubicBezier(t, x1, y1, x2, y2) {
        if (t <= 0) {
            return 0;
        }
        if (t >= 1) {
            return 1;
        }
        const sample = (u, a, b) => (((1 - 3 * b + 3 * a) * u + (3 * b - 6 * a)) * u + 3 * a) * u;
        const slope = (u, a, b) => (3 * (1 - 3 * b + 3 * a) * u + 2 * (3 * b - 6 * a)) * u + 3 * a;

        let u = t;
        for (let i = 0; i < 6; i++) {
            const x = sample(u, x1, x2) - t;
            const d = slope(u, x1, x2);
            if (Math.abs(x) < 1e-6) {
                return sample(u, y1, y2);
            }
            if (Math.abs(d) < 1e-6) {
                break;
            }
            u -= x / d;
            if (u < 0 || u > 1) {
                break;
            }
        }

        let lo = 0;
        let hi = 1;
        u = t;
        for (let i = 0; i < 12; i++) {
            const x = sample(u, x1, x2);
            if (Math.abs(x - t) < 1e-6) {
                break;
            }
            if (x < t) {
                lo = u;
            } else {
                hi = u;
            }
            u = 0.5 * (lo + hi);
        }
        return sample(u, y1, y2);
    }

    /**
     * Clones array values cleanly so evaluation never mutates stored keyframe state.
     * @param {number[] | number | boolean} value Keyframe value.
     * @returns {number[] | number | boolean}
     */
    cloneValue(value) {
        return Array.isArray(value) ? [...value] : value;
    }

}
