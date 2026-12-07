import {
    AdditiveBlending, CanvasTexture, CircleGeometry, Color, DataTexture, ExtrudeGeometry, Group,
    LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry,
    Shape, Sprite, SpriteMaterial, SRGBColorSpace
} from 'three';
import {MARKER_PIN_SCALE} from '../Data/Constants.js';

/**
 * Procedural 3D model factory for floating teardrop waypoint pins with golden border,
 * front/back badge text, glowing ground dot, and subtle halo.
 */
export class WaypointPin {
    /**
     * @typedef {object} WaypointPinNode
     * @property {Group} root Scene root group positioned at the marker coordinates.
     * @property {Mesh} border Outer teardrop border mesh.
     * @property {Mesh} body Inner solid teardrop body mesh.
     * @property {Mesh} labelFront Front-facing badge text plane.
     * @property {Mesh} labelBack Rear-facing badge text plane.
     * @property {Mesh} groundDot Glowing anchor disc on the ground.
     * @property {Mesh} groundGlow Soft radial glow plane beneath the ground dot.
     * @property {Sprite} halo Soft warm ambient glow behind the floating pin.
     * @property {string | null} badgeText Last rendered badge text for change detection.
     * @property {boolean} billboard Whether this pin rotates around Y to face the camera.
     * @property {number[]} baseRotation Base Euler rotation [x, y, z] in radians.
     */

    constructor() {
        /** @type {Map<string, CanvasTexture>} */
        this.labelTextures = new Map();
        this.dotColor = new Color();
        this.dotHighlight = new Color(0xfff1cc);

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
    }

    /**
     * Converts SVG teardrop path segments (48x74 coordinate space, ground anchor at y=74) into a Three.js Shape.
     * @param {Array<number[]>} segments First entry is [x, y] start point; subsequent entries are cubic Bezier tuples.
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
     * Instantiates the Three.js meshes, glow helpers, and badge planes for one waypoint pin.
     * @param {string} id Unique marker identifier attached via userData.
     * @returns {WaypointPinNode}
     */
    createNode(id) {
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
        labelFront.visible = false;

        const labelBack = new Mesh(this.labelGeometry, new MeshBasicMaterial({
            transparent: true, depthWrite: false, toneMapped: false
        }));
        labelBack.position.set(0, labelY, -.029);
        labelBack.rotation.y = Math.PI;
        labelBack.visible = false;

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
        groundGlow.userData.excludeFromBounds = true;

        const halo = new Sprite(new SpriteMaterial({
            map: this.glowTexture,
            transparent: true,
            blending: AdditiveBlending,
            depthWrite: false,
            toneMapped: false
        }));
        halo.position.y = (74 - 32.5) * MARKER_PIN_SCALE;
        halo.scale.set(1.05, 1.28, 1);
        halo.userData.excludeFromBounds = true;

        border.userData.markerId = body.userData.markerId = groundDot.userData.markerId = id;
        root.add(halo, groundGlow, groundDot, border, body, labelFront, labelBack);

        return {
            root,
            border,
            body,
            labelFront,
            labelBack,
            groundDot,
            groundGlow,
            halo,
            badgeText: null,
            billboard: false,
            baseRotation: [0, 0, 0]
        };
    }

    /**
     * Applies material colors, texture, glow intensity, shadow flags, and badge text to a pin node.
     * @param {WaypointPinNode} node Target pin node bundle.
     * @param {import('../Data/Constants.js').MARKER_STYLE} style Visual style parameters.
     * @param {string | undefined} badge Optional short label displayed on front and back.
     */
    applyAppearance(node, style, badge) {
        const {border, body, labelFront, labelBack, groundDot, groundGlow, halo} = node;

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

    /**
     * Returns a cached high-DPI canvas texture displaying custom waypoint badge text.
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
     * Disposes the per-node materials owned by a single waypoint pin instance.
     * @param {WaypointPinNode} node Pin node bundle created by createNode().
     */
    disposeNode({border, body, labelFront, labelBack, groundDot, groundGlow, halo}) {
        border.material.dispose();
        body.material.dispose();
        labelFront.material.dispose();
        labelBack.material.dispose();
        groundDot.material.dispose();
        groundGlow.material.dispose();
        halo.material.dispose();
    }

    /**
     * Releases all shared geometries and procedural textures owned by this factory.
     */
    dispose() {
        for (const texture of this.labelTextures.values()) {
            texture.dispose();
        }
        this.labelTextures.clear();
        this.borderGeometry.dispose();
        this.bodyGeometry.dispose();
        this.labelGeometry.dispose();
        this.groundDotGeometry.dispose();
        this.groundGlowGeometry.dispose();
        this.texture.dispose();
        this.glowTexture.dispose();
    }
}
