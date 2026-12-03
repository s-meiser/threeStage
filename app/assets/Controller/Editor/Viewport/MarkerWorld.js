import {
    AdditiveBlending, CanvasTexture, CircleGeometry, Color, DataTexture, EdgesGeometry, ExtrudeGeometry, Group,
    LinearFilter, LinearMipmapLinearFilter, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial,
    MeshStandardMaterial, PlaneGeometry, Shape, Sprite, SpriteMaterial, SRGBColorSpace, Vector3
} from 'three';
import {MARKER_PIN_SCALE} from '../Data/Constants.js';
import {Visibility} from './Visibility.js';

/** Renders floating teardrop waypoint pins with border, index badge, ground dot, and subtle glow. */
export class MarkerWorld {

    /**
     * @param {import('three').Scene} scene Active Three.js scene.
     * @param {string} selectionColor Hex CSS color used for the selection outline.
     * @param {import('../Data/SceneGroups.js').SceneGroups | null} [groups=null] Optional custom layer groups.
     */
    constructor(scene, selectionColor, groups = null) {
        this.scene = scene;
        this.groups = groups;
        this.visibility = new Visibility();
        this.nodes = new Map();
        /** @type {Map<string, CanvasTexture>} */
        this.labelTextures = new Map();
        this.dotColor = new Color();
        this.dotHighlight = new Color(0xfff1cc);
        this.cameraWorldPosition = new Vector3();
        this.cameraLocalPosition = new Vector3();

        const outerShape = this.createPinShape([
            [24, 1],
            [36.7, 1, 47, 11.3, 47, 24],
            [47, 34.6, 41.1, 41.2, 34.6, 48.4],
            [29.5, 54.1, 26.1, 58.5, 24, 64],
            [21.9, 58.5, 18.5, 54.1, 13.4, 48.4],
            [6.9, 41.2, 1, 34.6, 1, 24],
            [1, 11.3, 11.3, 1, 24, 1]
        ]);
        const innerShape = this.createPinShape([
            [24, 3.5],
            [35.3, 3.5, 44.5, 12.7, 44.5, 24],
            [44.5, 33.5, 39.2, 39.5, 32.8, 46.7],
            [29.1, 50.8, 26.1, 54.7, 24, 59.1],
            [21.9, 54.7, 18.9, 50.8, 15.2, 46.7],
            [8.8, 39.5, 3.5, 33.5, 3.5, 24],
            [3.5, 12.7, 12.7, 3.5, 24, 3.5]
        ]);

        this.borderGeometry = new ExtrudeGeometry(outerShape, {
            depth: .044, bevelEnabled: false, curveSegments: 24
        }).translate(0, 0, -.022);
        this.bodyGeometry = new ExtrudeGeometry(innerShape, {
            depth: .052, bevelEnabled: false, curveSegments: 24
        }).translate(0, 0, -.026);

        this.labelGeometry = new PlaneGeometry(.48, .48);
        this.groundDotGeometry = new CircleGeometry(7 * MARKER_PIN_SCALE, 24).rotateX(-Math.PI / 2);
        this.groundGlowGeometry = new PlaneGeometry(.54, .54).rotateX(-Math.PI / 2);

        this.texture = this.createTexture(64, (x, y) => {
            const fleck = ((x * 11 + y * 29 + x * y * 7) % 37) / 37;
            return [205 + 32 * fleck + 12 * Math.cos(y * Math.PI / 2), 255];
        });
        this.glowTexture = this.createTexture(64, (x, y) => {
            const radius = Math.hypot(x / 31.5 - 1, y / 31.5 - 1);
            return [255, 255 * Math.max(0, 1 - radius) ** 2.4];
        });

        this.outline = new LineSegments(new EdgesGeometry(this.borderGeometry, 24), new LineBasicMaterial({
            color: selectionColor, depthWrite: false, toneMapped: false
        }));
        this.outline.userData.isEditorHelper = true;
        this.outline.scale.setScalar(1.03);
    }

    /**
     * Converts SVG teardrop path segments (48x74 coordinate space, ground anchor at y=74) into a Three.js Shape.
     * @param {Array<number[]>} segments First entry is [x, y] start point; subsequent entries are cubic Bezier control tuples.
     * @returns {Shape}
     */
    createPinShape(segments) {
        const toX = (x) => (x - 24) * MARKER_PIN_SCALE;
        const toY = (y) => (74 - y) * MARKER_PIN_SCALE;
        const shape = new Shape();
        const [[startX, startY], ...curves] = segments;
        shape.moveTo(toX(startX), toY(startY));
        for (const [cp1x, cp1y, cp2x, cp2y, x, y] of curves) {
            shape.bezierCurveTo(toX(cp1x), toY(cp1y), toX(cp2x), toY(cp2y), toX(x), toY(y));
        }
        return shape;
    }

    /**
     * Synchronizes scene meshes and their group parenting with editor records.
     * Returns true when the scene tree hierarchy changed (added, removed, or reparented).
     * @param {Map<string, import('../Data/SceneObjects.js').Marker>} records Active marker records.
     * @param {string | undefined} selectedId Currently selected marker ID.
     * @returns {boolean}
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

        for (const {id, name, badge, groupId, position, rotation, scale, billboard, action, style} of records.values()) {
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

            const {root, border, body, labelFront, labelBack, groundDot, groundGlow, halo} = node;
            const [rx = 0, ry = 0, rz = 0] = rotation ?? [];
            const [sx = 1, sy = 1, sz = 1] = scale ?? [];
            node.billboard = Boolean(billboard);
            node.baseRotation = [rx, ry, rz];

            root.name = name;
            root.position.fromArray(position);
            root.rotation.set(rx, ry, rz);
            root.scale.set(sx * style.size, sy * style.size, sz * style.size);
            root.userData.interaction = action
                ? {enabled: true, action: action.type, target: action.target, label: action.label || name}
                : null;

            border.material.color.set(style.emissive);
            border.material.emissive.set(style.emissive);
            border.material.emissiveIntensity = .58 + Math.min(.5, style.glow * .35);

            body.material.color.set(style.color);
            body.material.emissive.set(style.color);
            body.material.emissiveIntensity = .28;
            body.material.roughness = style.roughness;
            const texture = style.texture === 'brushed' ? this.texture : null;
            if (body.material.map !== texture) {
                body.material.map = body.material.bumpMap = texture;
                body.material.needsUpdate = true;
            }

            const badgeText = typeof badge === 'string' ? badge.trim() : '';
            if (node.badgeText !== badgeText) {
                node.badgeText = badgeText;
                const badgeTexture = badgeText ? this.getLabelTexture(badgeText) : null;
                labelFront.material.map = badgeTexture;
                labelBack.material.map = badgeTexture;
                labelFront.material.needsUpdate = true;
                labelBack.material.needsUpdate = true;
                labelFront.visible = Boolean(badgeTexture);
                labelBack.visible = Boolean(badgeTexture);
            }

            this.dotColor.set(style.emissive).lerp(this.dotHighlight, .35);
            groundDot.material.color.copy(this.dotColor);

            const hasGlow = style.glow > 0;
            groundGlow.material.color.set(style.emissive);
            groundGlow.material.opacity = Math.min(.75, style.glow * .95);
            groundGlow.visible = hasGlow;

            halo.material.color.set(style.emissive);
            halo.material.opacity = Math.min(.52, style.glow * .55);
            halo.visible = hasGlow;

            for (const mesh of [border, body]) {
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
     * Rotates billboard-enabled markers around their local Y axis so they always face the camera.
     * @param {import('three').Camera} camera Active viewport camera.
     */
    orientToCamera(camera) {
        if (!camera) {
            return;
        }
        let hasBillboard = false;
        for (const node of this.nodes.values()) {
            if (node.billboard) {
                hasBillboard = true;
                break;
            }
        }
        if (!hasBillboard) {
            return;
        }

        camera.getWorldPosition(this.cameraWorldPosition);
        for (const node of this.nodes.values()) {
            if (!node.billboard || !node.root.parent) {
                continue;
            }
            node.root.parent.updateWorldMatrix(true, false);
            this.cameraLocalPosition.copy(this.cameraWorldPosition);
            node.root.parent.worldToLocal(this.cameraLocalPosition);
            const dx = this.cameraLocalPosition.x - node.root.position.x;
            const dz = this.cameraLocalPosition.z - node.root.position.z;
            if (dx * dx + dz * dz > 1e-8) {
                const [rx, , rz] = node.baseRotation;
                node.root.rotation.set(rx, Math.atan2(dx, dz), rz);
            }
        }
    }

    /**
     * Finds the nearest visible marker surface under a viewport click.
     * @param {import('three').Raycaster} ray Active viewport raycaster.
     * @returns {import('three').Intersection | undefined}
     */
    pick(ray) {
        const meshes = [...this.nodes.values()]
            .filter(({root}) => this.visibility.isVisible(root))
            .flatMap(({border, body, groundDot}) => [border, body, groundDot]);
        return ray.intersectObjects(meshes, false)[0];
    }

    /**
     * Creates the floating pin, border, index badge planes, ground dot, and subtle glow for one marker.
     * @param {string} id Unique marker identifier.
     * @returns {object}
     */
    create(id) {
        const root = new Group();
        root.userData.markerId = id;
        root.userData.isMarker = true;

        const border = new Mesh(this.borderGeometry, new MeshStandardMaterial({roughness: .45, metalness: 0}));
        const body = new Mesh(this.bodyGeometry, new MeshStandardMaterial({metalness: 0, bumpScale: .012}));

        const labelY = (74 - 24.5) * MARKER_PIN_SCALE;
        const labelFront = new Mesh(this.labelGeometry, new MeshBasicMaterial({
            transparent: true, depthWrite: false, toneMapped: false
        }));
        labelFront.position.set(0, labelY, .029);

        const labelBack = new Mesh(this.labelGeometry, new MeshBasicMaterial({
            transparent: true, depthWrite: false, toneMapped: false
        }));
        labelBack.position.set(0, labelY, -.029);
        labelBack.rotation.y = Math.PI;

        const groundDot = new Mesh(this.groundDotGeometry, new MeshBasicMaterial({
            color: 0xffd68e, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2
        }));
        groundDot.position.y = .012;

        const groundGlow = new Mesh(this.groundGlowGeometry, new MeshBasicMaterial({
            map: this.glowTexture,
            transparent: true,
            blending: AdditiveBlending,
            depthWrite: false,
            toneMapped: false
        }));
        groundGlow.position.y = .008;

        const halo = new Sprite(new SpriteMaterial({
            map: this.glowTexture,
            transparent: true,
            blending: AdditiveBlending,
            depthWrite: false,
            toneMapped: false
        }));
        halo.position.y = (74 - 32.5) * MARKER_PIN_SCALE;
        halo.scale.set(1.05, 1.28, 1);

        border.userData.markerId = body.userData.markerId = groundDot.userData.markerId = id;
        root.add(halo, groundGlow, groundDot, border, body, labelFront, labelBack);
        this.scene.add(root);

        const node = {
            root, border, body, labelFront, labelBack, groundDot, groundGlow, halo,
            badgeText: null, billboard: false, baseRotation: [0, 0, 0]
        };
        labelFront.visible = false;
        labelBack.visible = false;
        this.nodes.set(id, node);
        return node;
    }

    /**
     * Returns a cached high-DPI canvas texture displaying the custom waypoint badge text.
     * Automatically scales font size so multi-character labels fit inside the pin head.
     * @param {string} text Formatted label (e.g. '01', 'A', 'Info').
     * @returns {CanvasTexture | null}
     */
    getLabelTexture(text) {
        if (this.labelTextures.has(text)) {
            return this.labelTextures.get(text);
        }
        if (typeof document === 'undefined') {
            return null;
        }
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 128;
        const context = canvas.getContext('2d');
        if (!context) {
            return null;
        }
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = '#ffedcb';
        context.textAlign = 'center';
        context.textBaseline = 'middle';

        let fontSize = 66;
        const fontFamily = 'Roboto, system-ui, -apple-system, sans-serif';
        context.font = `700 ${fontSize}px ${fontFamily}`;
        const measuredWidth = context.measureText(text).width;
        if (measuredWidth > 104) {
            fontSize = Math.max(24, Math.floor(fontSize * (104 / measuredWidth)));
            context.font = `700 ${fontSize}px ${fontFamily}`;
        }
        context.fillText(text, 64, 67);

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.magFilter = LinearFilter;
        texture.needsUpdate = true;
        this.labelTextures.set(text, texture);
        return texture;
    }

    /**
     * Removes one marker node and disposes its individually owned materials.
     * @param {object} node Marker render bundle created by create().
     */
    remove({root, border, body, labelFront, labelBack, groundDot, groundGlow, halo}) {
        if (this.outline.parent === root) {
            this.outline.removeFromParent();
        }
        root.removeFromParent();
        border.material.dispose();
        body.material.dispose();
        labelFront.material.dispose();
        labelBack.material.dispose();
        groundDot.material.dispose();
        groundGlow.material.dispose();
        halo.material.dispose();
    }

    /**
     * Creates a small shared grayscale texture with an optional alpha falloff.
     * @param {number} size Square texture resolution in pixels.
     * @param {(x: number, y: number) => [number, number]} sample Returns [gray, alpha] in 0..255.
     * @returns {DataTexture}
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
        for (const texture of this.labelTextures.values()) {
            texture.dispose();
        }
        this.labelTextures.clear();
        this.outline.geometry.dispose();
        this.outline.material.dispose();
        this.borderGeometry.dispose();
        this.bodyGeometry.dispose();
        this.labelGeometry.dispose();
        this.groundDotGeometry.dispose();
        this.groundGlowGeometry.dispose();
        this.texture.dispose();
        this.glowTexture.dispose();
        this.nodes.clear();
    }

}
