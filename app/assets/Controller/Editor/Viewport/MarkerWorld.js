import {
    AdditiveBlending, CylinderGeometry, DataTexture, EdgesGeometry, ExtrudeGeometry, Group, LinearFilter,
    LinearMipmapLinearFilter, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, Shape, Sprite, SpriteMaterial
} from 'three';
import {MARKER_LAMP_Y} from '../Data/Constants.js';
import {Visibility} from './Visibility.js';

export class MarkerWorld {

    constructor(scene, selectionColor, groups = null) {
        this.scene = scene;
        this.groups = groups;
        this.visibility = new Visibility();
        this.nodes = new Map();

        const shape = new Shape();
        shape.moveTo(0, .025);
        shape.bezierCurveTo(-.1, .26, -.35, .45, -.35, MARKER_LAMP_Y);
        shape.bezierCurveTo(-.35, 1.13, .35, 1.13, .35, MARKER_LAMP_Y);
        shape.bezierCurveTo(.35, .45, .1, .26, 0, .025);

        this.bodyGeometry = new ExtrudeGeometry(shape, {
            depth: .13, bevelSize: .022, bevelThickness: .022, bevelSegments: 3, curveSegments: 10
        }).translate(0, 0, -.065);
        this.lampGeometry = new CylinderGeometry(.205, .205, .18, 32).rotateX(Math.PI / 2).translate(0, MARKER_LAMP_Y, 0);

        this.texture = this.createTexture(64, (x, y) => {
            const fleck = ((x * 11 + y * 29 + x * y * 7) % 37) / 37;
            return [205 + 32 * fleck + 12 * Math.cos(y * Math.PI / 2), 255];
        });
        this.glowTexture = this.createTexture(64, (x, y) => {
            const radius = Math.hypot(x / 31.5 - 1, y / 31.5 - 1);
            return [255, 255 * Math.max(0, 1 - radius) ** 2];
        });

        this.outline = new LineSegments(new EdgesGeometry(this.bodyGeometry, 24), new LineBasicMaterial({
            color: selectionColor, depthWrite: false, toneMapped: false
        }));
        this.outline.userData.isEditorHelper = true;
        this.outline.scale.setScalar(1.025);
    }

    /**
     * Synchronizes scene meshes and their group parenting with editor records.
     * Returns true when the scene tree hierarchy changed (added, removed, or reparented).
     */
    update(records, selectedId) {
        let structureChanged = false;

        for (const [id, node] of this.nodes) {
            if (!records.has(id)) {
                this.remove(node);
                this.nodes.delete(id);
                structureChanged = true;
            }
        }

        for (const {id, name, groupId, position, style} of records.values()) {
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

            const {root, body, lamp, halo} = node;
            root.name = name;
            root.position.fromArray(position);
            root.scale.setScalar(style.size);
            body.material.color.set(style.color);
            body.material.roughness = style.roughness;
            const texture = style.texture === 'brushed' ? this.texture : null;
            if (body.material.map !== texture) {
                body.material.map = body.material.bumpMap = texture;
                body.material.needsUpdate = true;
            }
            lamp.material.color.set(style.emissive).multiplyScalar(.38);
            lamp.material.emissive.set(style.emissive);
            lamp.material.emissiveIntensity = style.glow;
            halo.material.color.set(style.emissive);
            halo.material.opacity = Math.min(.9, style.glow * .42);
            halo.visible = style.glow > 0;
            for (const mesh of [body, lamp]) {
                mesh.castShadow = style.castShadow;
                mesh.receiveShadow = style.receiveShadow;
            }
        }

        const selected = this.nodes.get(selectedId);
        if (selected) {
            selected.root.add(this.outline);
        } else {
            this.outline.removeFromParent();
        }

        return structureChanged;
    }

    /**
     * Finds the nearest visible marker surface under a viewport click.
     */
    pick(ray) {
        const meshes = [...this.nodes.values()]
            .filter(({root}) => this.visibility.isVisible(root))
            .flatMap(({body, lamp}) => [body, lamp]);
        return ray.intersectObjects(meshes, false)[0];
    }

    /**
     * Creates the meshes and glow sprite for one marker record.
     */
    create(id) {
        const root = new Group();
        root.userData.markerId = id;
        root.userData.isMarker = true;

        const body = new Mesh(this.bodyGeometry, new MeshStandardMaterial({metalness: .4, bumpScale: .016}));
        const lamp = new Mesh(this.lampGeometry, new MeshStandardMaterial({roughness: .42}));
        const halo = new Sprite(new SpriteMaterial({
            map: this.glowTexture, blending: AdditiveBlending, depthWrite: false, toneMapped: false
        }));
        halo.position.y = MARKER_LAMP_Y;
        halo.scale.set(1.5, 1.5, 1);
        body.userData.markerId = lamp.userData.markerId = id;
        root.add(body, lamp, halo);
        this.scene.add(root);

        const node = {root, body, lamp, halo};
        this.nodes.set(id, node);
        return node;
    }

    /**
     * Removes one marker node and disposes its individually owned materials.
     */
    remove({root, body, lamp, halo}) {
        if (this.outline.parent === root) {
            this.outline.removeFromParent();
        }
        root.removeFromParent();
        body.material.dispose();
        lamp.material.dispose();
        halo.material.dispose();
    }

    /**
     * Creates a small shared grayscale texture with an optional alpha falloff.
     */
    createTexture(size, sample) {
        const pixels = new Uint8Array(size * size * 4);
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const [gray, alpha] = sample(x, y);
                pixels.set([gray, gray, gray, alpha], (y * size + x) * 4);
            }
        }
        const texture = new DataTexture(pixels, size, size);
        texture.generateMipmaps = true;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.magFilter = LinearFilter;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Releases shared mesh and texture resources and removes all marker nodes.
     */
    dispose() {
        this.outline.removeFromParent();
        for (const node of this.nodes.values()) {
            this.remove(node);
        }
        this.outline.geometry.dispose();
        this.outline.material.dispose();
        this.bodyGeometry.dispose();
        this.lampGeometry.dispose();
        this.texture.dispose();
        this.glowTexture.dispose();
        this.nodes.clear();
    }

}
