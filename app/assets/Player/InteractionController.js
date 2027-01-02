import {Raycaster, Vector2} from 'three';
import {INTERACTION_ACTIONS} from '../Controller/Editor/Data/Constants.js';
import {Visibility} from '../Controller/Editor/Viewport/Visibility.js';

const CLICK_MOVE_THRESHOLD_PX = 6;

/**
 * Unified hover & click/tap raycaster for ThreeStagePlayer scenes.
 * Handles declarative object & waypoint marker interactions (`section`, `url`, `scene`, `event`),
 * dispatches cancelable `threestage:interact` DOM events, and renders an optional hover tooltip.
 */
export class InteractionController {

    /**
     * @param {object} options Runtime references and callbacks.
     * @param {HTMLElement} options.host Root container receiving custom events and tooltip overlay.
     * @param {HTMLCanvasElement} options.canvas Render canvas listening for pointer events.
     * @param {() => import('../Controller/Editor/Scenes/EmptyScene.js').EmptyScene | null} options.getScene Active scene getter.
     * @param {() => import('../Controller/Editor/World/MarkerWorld.js').MarkerWorld | null} options.getMarkers Active marker world getter.
     * @param {(sceneId: string) => void | Promise<void>} [options.onSceneSwitch] Handler for `action: 'scene'`.
     * @param {AbortSignal} options.signal Lifecycle abort signal.
     */
    constructor({host, canvas, getScene, getMarkers, onSceneSwitch = null, onObjectClick = null, signal}) {
        this.host = host;
        this.canvas = canvas;
        this.getScene = getScene;
        this.getMarkers = getMarkers;
        this.onSceneSwitch = onSceneSwitch;
        this.onObjectClick = onObjectClick;
        this.visibility = new Visibility();
        this.raycaster = new Raycaster();
        this.ndc = new Vector2();
        this.enabled = true;
        this.pointerDown = null;
        this.hovered = null;
        this.tooltip = this.createTooltip();

        canvas.addEventListener('pointerdown', this.handlePointerDown, {signal});
        canvas.addEventListener('pointermove', this.handlePointerMove, {signal});
        canvas.addEventListener('pointerup', this.handlePointerUp, {signal});
        canvas.addEventListener('pointerleave', this.handlePointerLeave, {signal});
    }

    /**
     * Creates a lightweight floating tooltip node inside the player host.
     * @returns {HTMLDivElement}
     */
    createTooltip() {
        const tip = document.createElement('div');
        tip.dataset.threestageTooltip = '';
        tip.hidden = true;
        tip.style.position = 'absolute';
        tip.style.pointerEvents = 'none';
        tip.style.zIndex = '20';
        tip.style.padding = '0.35rem 0.65rem';
        tip.style.borderRadius = '6px';
        tip.style.background = 'rgba(10, 14, 24, 0.88)';
        tip.style.border = '1px solid rgba(142, 216, 245, 0.35)';
        tip.style.color = '#f0f6fc';
        tip.style.fontSize = '0.82rem';
        tip.style.lineHeight = '1.25';
        tip.style.whiteSpace = 'nowrap';
        tip.style.boxShadow = '0 6px 18px rgba(0, 0, 0, 0.35)';
        tip.style.transform = 'translate(-50%, calc(-100% - 12px))';
        this.host.append(tip);
        return tip;
    }

    /**
     * Converts a client pointer position to normalized device coordinates and updates the raycaster.
     * @param {PointerEvent} event Browser pointer event.
     * @returns {boolean} True when camera and canvas bounds are valid.
     */
    updateRay(event) {
        const scene = this.getScene();
        const camera = scene?.camera?.object;
        if (!camera) {
            return false;
        }
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
            return false;
        }
        this.ndc.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -(((event.clientY - rect.top) / rect.height) * 2 - 1)
        );
        this.raycaster.setFromCamera(this.ndc, camera);
        return true;
    }

    /**
     * Walks up from a raycast hit object to locate the nearest interactive ancestor node.
     * @param {import('three').Object3D | null | undefined} object Hit mesh or child node.
     * @returns {{object: import('three').Object3D, interaction: {action: string, target: string, label: string}} | null}
     */
    findInteractiveOwner(object) {
        let current = object;
        while (current) {
            const interaction = current.userData?.interaction;
            if (interaction?.enabled && INTERACTION_ACTIONS.has(interaction.action)) {
                return {
                    object: current,
                    interaction: {
                        action: interaction.action,
                        target: String(interaction.target ?? '').trim(),
                        label: String(interaction.label || current.name || '').trim()
                    }
                };
            }
            current = current.parent;
        }
        return null;
    }

    /**
     * Raycasts visible props and waypoint markers and returns the nearest interactive hit.
     * @param {PointerEvent} event Browser pointer event.
     * @returns {{object: import('three').Object3D, interaction: {action: string, target: string, label: string}, distance: number} | null}
     */
    pickInteractive(event) {
        if (!this.enabled || !this.updateRay(event)) {
            return null;
        }
        const scene = this.getScene();
        const markers = this.getMarkers();
        const candidates = [];

        if (markers) {
            const hit = markers.pick(this.raycaster);
            if (hit) {
                const owner = this.findInteractiveOwner(hit.object);
                if (owner) {
                    candidates.push({...owner, distance: hit.distance});
                }
            }
        }

        if (scene?.props && this.visibility.isVisible(scene.props)) {
            const propHits = this.raycaster.intersectObjects(scene.props.children, true);
            for (const hit of propHits) {
                if (!this.visibility.isVisible(hit.object)) {
                    continue;
                }
                const owner = this.findInteractiveOwner(hit.object);
                if (owner) {
                    candidates.push({...owner, distance: hit.distance});
                    break;
                }
            }
        }

        candidates.sort((a, b) => a.distance - b.distance);
        return candidates[0] ?? null;
    }

    /**
     * Validates an external or relative URL before navigating so unsafe schemes are rejected.
     * @param {string} rawUrl Candidate target URL.
     * @returns {string | null}
     */
    resolveSafeUrl(rawUrl) {
        if (!rawUrl) {
            return null;
        }
        try {
            const parsed = new URL(rawUrl, window.location.href);
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                return parsed.href;
            }
        } catch {
            return null;
        }
        return null;
    }

    /**
     * Records pointer press coordinates to distinguish intentional clicks/taps from orbit drags.
     * @param {PointerEvent} event
     */
    handlePointerDown = (event) => {
        if (!this.enabled || (event.pointerType === 'mouse' && event.button !== 0)) {
            return;
        }
        this.pointerDown = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY
        };
    };

    /**
     * Updates cursor and floating hover label for desktop pointer movement.
     * @param {PointerEvent} event
     */
    handlePointerMove = (event) => {
        if (!this.enabled || event.pointerType !== 'mouse') {
            return;
        }
        if (this.pointerDown) {
            const moved = Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y);
            if (moved > CLICK_MOVE_THRESHOLD_PX) {
                this.clearHover();
                return;
            }
        }

        const hit = this.pickInteractive(event);
        this.hovered = hit;
        if (!hit) {
            this.clearHover();
            return;
        }

        this.canvas.style.cursor = 'pointer';
        if (hit.interaction.label) {
            const rect = this.host.getBoundingClientRect();
            this.tooltip.textContent = hit.interaction.label;
            this.tooltip.style.left = `${event.clientX - rect.left}px`;
            this.tooltip.style.top = `${event.clientY - rect.top}px`;
            this.tooltip.hidden = false;
        } else {
            this.tooltip.hidden = true;
        }
    };

    /**
     * Raycasts visible props and waypoint markers to locate any clicked 3D object for script `onClick` hooks.
     * @param {PointerEvent} event Browser pointer event.
     * @returns {{object: import('three').Object3D | null, name: string, markerId: string | null, point: import('three').Vector3 | null}}
     */
    pickAnyObject(event) {
        if (!this.enabled || !this.updateRay(event)) {
            return {object: null, name: '', markerId: null, point: null};
        }
        const scene = this.getScene();
        const markers = this.getMarkers();
        const candidates = [];

        if (markers) {
            const hit = markers.pick(this.raycaster);
            if (hit) {
                let owner = hit.object;
                let markerId = null;
                let cursor = hit.object;
                while (cursor) {
                    if (cursor.userData?.markerId) {
                        markerId = cursor.userData.markerId;
                        owner = cursor;
                        break;
                    }
                    cursor = cursor.parent;
                }
                candidates.push({
                    object: owner,
                    name: owner?.name || '',
                    markerId,
                    point: hit.point?.clone?.() ?? null,
                    distance: hit.distance
                });
            }
        }

        if (scene?.props && this.visibility.isVisible(scene.props)) {
            const propHits = this.raycaster.intersectObjects(scene.props.children, true);
            for (const hit of propHits) {
                if (!this.visibility.isVisible(hit.object)) {
                    continue;
                }
                let owner = hit.object;
                let cursor = hit.object;
                while (cursor) {
                    if (cursor.userData?.projectKey) {
                        owner = cursor;
                        break;
                    }
                    cursor = cursor.parent;
                }
                candidates.push({
                    object: owner,
                    name: owner?.name || '',
                    markerId: null,
                    point: hit.point?.clone?.() ?? null,
                    distance: hit.distance
                });
                break;
            }
        }

        candidates.sort((a, b) => a.distance - b.distance);
        return candidates[0] ?? {object: null, name: '', markerId: null, point: null};
    }

    /**
     * Dispatches `threestage:interact` and executes the built-in action on clean click/tap release.
     * Also forwards general 3D object clicks to `onObjectClick` (for user `onClick(ctx, hit)` scripts).
     * @param {PointerEvent} event
     */
    handlePointerUp = (event) => {
        if (!this.enabled || !this.pointerDown || event.pointerId !== this.pointerDown.pointerId) {
            return;
        }
        const start = this.pointerDown;
        this.pointerDown = null;

        const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y);
        if (moved > CLICK_MOVE_THRESHOLD_PX) {
            return;
        }

        if (this.onObjectClick) {
            this.onObjectClick(this.pickAnyObject(event));
        }

        const hit = this.pickInteractive(event);
        if (!hit) {
            return;
        }

        const {action, target, label} = hit.interaction;
        const customEvent = new CustomEvent('threestage:interact', {
            bubbles: true,
            composed: true,
            cancelable: true,
            detail: {
                action,
                target,
                label,
                objectName: hit.object.name || '',
                object: hit.object
            }
        });
        const allowDefault = this.host.dispatchEvent(customEvent);
        if (!allowDefault) {
            return;
        }

        if (action === 'scene' && target) {
            void this.onSceneSwitch?.(target);
        } else if (action === 'section' && target) {
            const section = document.getElementById(target);
            section?.scrollIntoView({behavior: 'smooth', block: 'start'});
        } else if (action === 'url' && target) {
            const safeUrl = this.resolveSafeUrl(target);
            if (safeUrl) {
                window.open(safeUrl, '_blank', 'noopener,noreferrer');
            }
        }
    };

    /**
     * Clears active hover state when the pointer leaves the canvas.
     */
    handlePointerLeave = () => {
        this.pointerDown = null;
        this.clearHover();
    };

    /**
     * Resets hover cursor and hides the tooltip.
     */
    clearHover() {
        this.hovered = null;
        this.canvas.style.cursor = '';
        if (this.tooltip) {
            this.tooltip.hidden = true;
        }
    }

    /**
     * Removes tooltip DOM element and resets cursor state.
     */
    dispose() {
        this.clearHover();
        this.tooltip?.remove();
        this.tooltip = null;
    }

}
