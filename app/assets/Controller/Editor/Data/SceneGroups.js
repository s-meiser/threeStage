import {Group, MathUtils} from 'three';
import { POSITION_LIMIT } from './Constants.js';

/**
 * @typedef {object} SceneGroupRecord
 * @property {string} id Stable group ID.
 * @property {string} name Display name in the layer tree.
 * @property {string | null} parentId Parent custom group ID, or null for top-level.
 */

export class SceneGroups {

    constructor(scene) {
        this.scene = scene;
        /** @type {Map<string, SceneGroupRecord>} */
        this.records = new Map();
        /** @type {Map<string, Group>} */
        this.nodes = new Map();
        this.groupCounter = 0;
        this.subgroupCounter = 0;
    }

    /**
     * Creates a new top-level group or nested subgroup in the scene.
     */
    add(parentId = null, customName = null) {
        const validParentId = parentId && this.nodes.has(parentId) ? parentId : null;
        const id = MathUtils.generateUUID();
        const name = customName ?? (
            validParentId ? `Untergruppe ${++this.subgroupCounter}` : `Gruppe ${++this.groupCounter}`
        );

        const group = new Group();
        group.name = name;
        group.userData.customGroupId = id;
        group.userData.isCustomGroup = true;

        const parentNode = validParentId ? this.nodes.get(validParentId) : this.scene;
        parentNode.add(group);

        this.records.set(id, {id, name, parentId: validParentId});
        this.nodes.set(id, group);
        return group;
    }

    /**
     * Removes a custom group and its nested custom subgroups, returning their IDs so child markers can be reassigned.
     */
    remove(id) {
        const record = this.records.get(id);
        const node = this.nodes.get(id);
        if (!record || !node) {
            return {removedIds: [], fallbackParentId: null};
        }

        const fallbackParentId = record.parentId && this.nodes.has(record.parentId) ? record.parentId : null;
        const fallbackNode = fallbackParentId ? this.nodes.get(fallbackParentId) : this.scene;

        const removedIds = [];
        const collect = (groupId) => {
            removedIds.push(groupId);
            for (const [childId, childRecord] of this.records) {
                if (childRecord.parentId === groupId) {
                    collect(childId);
                }
            }
        };
        collect(id);

        const removedSet = new Set(removedIds);
        const rescueMarkers = (groupNode) => {
            for (const child of [...groupNode.children]) {
                if (child.userData.isMarker) {
                    fallbackNode.add(child);
                } else if (child.userData.isCustomGroup) {
                    rescueMarkers(child);
                }
            }
        };
        rescueMarkers(node);

        node.removeFromParent();
        for (const removedId of removedSet) {
            this.records.delete(removedId);
            this.nodes.delete(removedId);
        }

        return {removedIds, fallbackParentId};
    }

    /**
     * Checks whether candidateId is equal to ancestorId or nested inside it.
     */
    isDescendant(candidateId, ancestorId) {
        let current = candidateId;
        while (current) {
            if (current === ancestorId) {
                return true;
            }
            current = this.records.get(current)?.parentId ?? null;
        }
        return false;
    }

    /**
     * Moves a custom group to a new parent group (or top-level scene) and optionally places it before/after a sibling.
     */
    move(id, newParentId = null, referenceObject = null, position = 'inside') {
        const record = this.records.get(id);
        const node = this.nodes.get(id);
        if (!record || !node) {
            return false;
        }
        const targetParentId = newParentId && this.nodes.has(newParentId) ? newParentId : null;
        if (this.isDescendant(targetParentId, id)) {
            return false;
        }

        const parentNode = targetParentId ? this.nodes.get(targetParentId) : this.scene;
        record.parentId = targetParentId;
        this.insertChild(parentNode, node, referenceObject, position);
        return true;
    }

    /**
     * Inserts a Three.js object into parentNode at a specific sibling position.
     */
    insertChild(parentNode, object, referenceObject = null, position = 'inside') {
        if (object.parent !== parentNode) {
            parentNode.add(object);
        }
        if (!referenceObject || referenceObject === object || position === 'inside') {
            return;
        }
        const children = parentNode.children;
        const fromIndex = children.indexOf(object);
        if (fromIndex !== -1) {
            children.splice(fromIndex, 1);
        }
        const refIndex = children.indexOf(referenceObject);
        if (refIndex === -1) {
            children.push(object);
            return;
        }
        const insertIndex = position === 'before' ? refIndex : refIndex + 1;
        children.splice(insertIndex, 0, object);
    }

    /**
     * Synchronizes stored group names from their live Three.js Group nodes.
     */
    syncNames() {
        for (const [id, node] of this.nodes) {
            const record = this.records.get(id);
            if (record) {
                record.name = node.name || record.name;
            }
        }
    }

    /**
     * Builds hierarchical select options in visual scene-tree order.
     */
    getOptions() {
        this.syncNames();
        const options = [];
        const visit = (parentNode, prefix = '') => {
            for (const child of parentNode.children) {
                const id = child.userData.customGroupId;
                if (!id || !this.records.has(id)) {
                    continue;
                }
                const label = prefix ? `${prefix} › ${child.name || 'Gruppe'}` : (child.name || 'Gruppe');
                options.push({value: id, label});
                visit(child, label);
            }
        };
        visit(this.scene);
        return options;
    }

    /**
     * Returns the chain of ancestor Three.js Group nodes from top-level down to the given group ID.
     */
    getGroupChain(groupId) {
        const chain = [];
        let currentId = groupId;
        while (currentId && this.nodes.has(currentId)) {
            chain.unshift(this.nodes.get(currentId));
            currentId = this.records.get(currentId)?.parentId ?? null;
        }
        return chain;
    }

    /**
     * Serializes custom groups in parent-before-child order.
     */
    toDocument() {
        this.syncNames();
        const list = [];
        const visit = (parentNode, parentId = null) => {
            for (const child of parentNode.children) {
                const id = child.userData.customGroupId;
                if (!id || !this.records.has(id)) {
                    continue;
                }
                list.push({
                    id,
                    name: child.name || 'Gruppe',
                    parentId,
                    visible: child.visible,
                    locked: Boolean(child.userData.locked),
                    renderOrder: child.renderOrder,
                    position: child.position.toArray(),
                    rotation: [child.rotation.x, child.rotation.y, child.rotation.z],
                    scale: child.scale.toArray()
                });
                visit(child, id);
            }
        };
        visit(this.scene);
        return list;
    }

    /**
     * Validates serialized custom groups from an imported project document.
     */
    readSceneGroups(document) {
        if (!document || document.groups === undefined) {
            return [];
        }
        if (!Array.isArray(document.groups)) {
            throw new Error('Die Datei enthält ungültige Gruppendaten.');
        }
        const ids = new Set();
        const groups = document.groups.map((entry) => {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)
                || typeof entry.id !== 'string' || !entry.id.trim() || ids.has(entry.id)
                || typeof entry.name !== 'string' || !entry.name.trim()
                || (entry.parentId !== null && entry.parentId !== undefined && typeof entry.parentId !== 'string')) {
                throw new Error('Die Datei enthält ungültige oder doppelte Gruppen.');
            }
            const vector = (v, fallback) => (
                Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) <= POSITION_LIMIT)
                    ? v
                    : fallback
            );
            ids.add(entry.id);
            return {
                id: entry.id,
                name: entry.name,
                parentId: entry.parentId ?? null,
                visible: typeof entry.visible === 'boolean' ? entry.visible : true,
                locked: Boolean(entry.locked),
                renderOrder: Number.isFinite(entry.renderOrder) ? entry.renderOrder : 0,
                position: vector(entry.position, [0, 0, 0]),
                rotation: vector(entry.rotation, [0, 0, 0]),
                scale: vector(entry.scale, [1, 1, 1])
            };
        });
        for (const group of groups) {
            if (group.parentId !== null && !ids.has(group.parentId)) {
                group.parentId = null;
            }
        }
        return groups;
    }

    /**
     * Replaces all custom groups in the live scene with validated records.
     */
    replace(groups) {
        for (const node of this.nodes.values()) {
            node.removeFromParent();
        }
        this.records.clear();
        this.nodes.clear();

        for (const entry of groups) {
            const group = new Group();
            group.name = entry.name;
            group.visible = entry.visible;
            group.renderOrder = entry.renderOrder;
            group.position.fromArray(entry.position);
            group.rotation.fromArray(entry.rotation);
            group.scale.fromArray(entry.scale);
            group.userData.customGroupId = entry.id;
            group.userData.isCustomGroup = true;
            group.userData.locked = Boolean(entry.locked);
            this.records.set(entry.id, {id: entry.id, name: entry.name, parentId: entry.parentId});
            this.nodes.set(entry.id, group);
        }

        for (const entry of groups) {
            const group = this.nodes.get(entry.id);
            const parent = entry.parentId ? this.nodes.get(entry.parentId) : this.scene;
            (parent ?? this.scene).add(group);
        }
    }

    /**
     * Removes all custom groups on editor disposal.
     */
    dispose() {
        for (const node of this.nodes.values()) {
            node.removeFromParent();
        }
        this.records.clear();
        this.nodes.clear();
    }

}
