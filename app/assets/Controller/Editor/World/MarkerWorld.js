import {WaypointPin} from '../Procedural/WaypointPin.js';
import {Visibility} from '../Viewport/Visibility.js';
import {Billboard} from './Billboard.js';

/** Synchronizes procedural waypoint pins with editor records, custom groups, picking, and camera billboarding. */
export class MarkerWorld {

    /**
     * @param {import('three').Scene} scene Active Three.js scene.
     * @param {import('../Data/SceneGroups.js').SceneGroups | null} [groups=null] Optional custom layer groups.
     */
    constructor(scene, groups = null) {
        this.scene = scene;
        this.groups = groups;
        this.pinFactory = new WaypointPin();
        this.billboard = new Billboard();
        this.visibility = new Visibility();
        /** @type {Map<string, import('../Procedural/WaypointPin.js').WaypointPinNode>} */
        this.nodes = new Map();
    }

    /**
     * Synchronizes scene meshes and their group parenting with editor records.
     * Returns true when the scene tree hierarchy changed (added, removed, or reparented).
     * @param {Map<string, import('../Data/SceneObjects.js').Marker>} records Active marker records.
     * @returns {boolean}
     */
    update(records) {
        let structureChanged = false;

        for (const [id, node] of this.nodes) {
            if (!records.has(id)) {
                this.remove(node);
                this.nodes.delete(id);
                structureChanged = true;
            }
        }

        for (const {id, name, badge, groupId, position, rotation, scale, billboard, locked, action, style} of records.values()) {
            let node = this.nodes.get(id);
            if (!node) {
                node = this.create(id);
                structureChanged = true;
            }

            const targetParent = (groupId && this.groups?.nodes.get(groupId)) || this.scene;
            if (node.root.parent !== targetParent) {
                targetParent.add(node.root);
                structureChanged = true;
            }

            const {root} = node;
            const [rx = 0, ry = 0, rz = 0] = rotation ?? [];
            const [sx = 1, sy = 1, sz = 1] = scale ?? [];
            node.billboard = Boolean(billboard);
            node.baseRotation = [rx, ry, rz];

            root.name = name;
            root.position.fromArray(position);
            root.rotation.set(rx, ry, rz);
            root.scale.set(sx * style.size, sy * style.size, sz * style.size);
            root.userData.locked = Boolean(locked);
            root.userData.interaction = action
                ? {enabled: true, action: action.type, target: action.target, label: action.label || name}
                : null;

            this.pinFactory.applyAppearance(node, style, badge);
        }

        return structureChanged;
    }

    /**
     * Rotates billboard-enabled markers around their local Y axis so they always face the camera.
     * @param {import('three').Camera} camera Active viewport camera.
     */
    orientToCamera(camera) {
        const targets = [];
        for (const node of this.nodes.values()) {
            if (node.billboard) {
                targets.push({object: node.root, baseRotation: node.baseRotation});
            }
        }
        if (targets.length > 0) {
            this.billboard.orientManyY(targets, camera);
        }
    }

    /**
     * Returns the live Three.js root group for a marker ID, if present.
     * @param {string | undefined} id Marker identifier.
     * @returns {import('three').Group | null}
     */
    getMarkerObject(id) {
        return id ? (this.nodes.get(id)?.root ?? null) : null;
    }

    /**
     * Finds the nearest visible, unlocked marker surface under a viewport click or hover.
     * @param {import('three').Raycaster} ray Active viewport raycaster.
     * @returns {import('three').Intersection | undefined}
     */
    pick(ray) {
        const meshes = [...this.nodes.values()]
            .filter(({root}) => this.visibility.isVisible(root) && !this.visibility.isLocked(root))
            .flatMap(({border, body, groundDot}) => [border, body, groundDot]);
        return ray.intersectObjects(meshes, false)[0];
    }

    /**
     * Creates and mounts a procedural waypoint pin node for one marker record.
     * @param {string} id Unique marker identifier.
     * @returns {import('../Procedural/WaypointPin.js').WaypointPinNode}
     */
    create(id) {
        const node = this.pinFactory.createNode(id);
        this.scene.add(node.root);
        this.nodes.set(id, node);
        return node;
    }

    /**
     * Removes one marker node and disposes its individually owned materials.
     * @param {import('../Procedural/WaypointPin.js').WaypointPinNode} node Marker node bundle.
     */
    remove(node) {
        node.root.removeFromParent();
        this.pinFactory.disposeNode(node);
    }

    /**
     * Releases shared procedural resources and removes all marker nodes.
     */
    dispose() {
        for (const node of this.nodes.values()) {
            this.remove(node);
        }
        this.nodes.clear();
        this.pinFactory.dispose();
    }
}
