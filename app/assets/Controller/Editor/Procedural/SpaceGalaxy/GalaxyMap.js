import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    CanvasTexture,
    Color,
    DoubleSide,
    Group,
    InstancedMesh,
    LineBasicMaterial,
    LineSegments,
    Matrix4,
    MeshBasicMaterial,
    PlaneGeometry,
    SphereGeometry,
    SRGBColorSpace,
    Vector3
} from 'three';

const STAR_PREFIXES = [
    'Nova', 'Sol', 'Vega', 'Antares', 'Rigel', 'Altair', 'Lyra', 'Orion', 'Sirius', 'Cygnus',
    'Draco', 'Centauri', 'Kestrel', 'Arcturus', 'Polaris', 'Aldebaran', 'Spica', 'Deneb', 'Procyon', 'Capella',
    'Regulus', 'Bellatrix', 'Castor', 'Pollux', 'Fomalhaut', 'Mira', 'Cetus', 'Aquila', 'Perseus', 'Andromeda'
];
const STAR_SUFFIXES = ['Prime', 'Major', 'Minor', 'I', 'II', 'III', 'IV', 'V', 'IX', 'Alpha', 'Beta', 'Gamma'];

/**
 * Procedural 150-star-system 3D galaxy map spanning ~200 x 200 units on the Y = 0 ecliptic plane.
 * Uses GPU instancing and merged LineSegments (3 draw calls total) for smooth 60 FPS performance,
 * with per-star hover labels and declarative click-to-scene transitions into the planet detail view.
 */
export class GalaxyMap {

    /**
     * Deterministic Mulberry32 PRNG so star positions, names, and hyperlanes stay repeatable.
     * @param {number} seed Integer seed.
     * @returns {() => number}
     */
    createRng(seed) {
        let a = (seed >>> 0) || 1;
        return () => {
            a |= 0;
            a = (a + 0x6d2b79f5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /**
     * Creates a soft radial corona glow texture with subtle diffraction spikes for instanced star halos.
     * @returns {CanvasTexture}
     */
    createCoronaTexture() {
        const size = 128;
        const half = size / 2;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
        grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
        grad.addColorStop(0.18, 'rgba(255, 250, 240, 0.78)');
        grad.addColorStop(0.42, 'rgba(255, 255, 255, 0.22)');
        grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        ctx.save();
        ctx.translate(half, half);
        for (const angle of [0, Math.PI / 2]) {
            ctx.save();
            ctx.rotate(angle);
            const spike = ctx.createLinearGradient(-half, 0, half, 0);
            spike.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
            spike.addColorStop(0.36, 'rgba(255, 255, 255, 0.16)');
            spike.addColorStop(0.5, 'rgba(255, 255, 255, 0.85)');
            spike.addColorStop(0.64, 'rgba(255, 255, 255, 0.16)');
            spike.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = spike;
            ctx.fillRect(-half, -1.2, size, 2.4);
            ctx.restore();
        }
        ctx.restore();

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Generates 150 organically spaced star systems inside a ~200 x 200 unit spiral-cluster galaxy
     * enforcing ~13–17 unit spacing between neighbors so systems remain legible and clickable.
     * @param {number} [count=150] Target star count.
     * @returns {Array<{id: number, name: string, pos: Vector3, radius: number, color: Color}>}
     */
    generateSystems(count = 150) {
        const rand = this.createRng(42071);
        const palette = [
            new Color('#fff4d6'), // Yellow-white G-type
            new Color('#9edcff'), // Blue-white B/A-type
            new Color('#ffc278'), // Warm orange K-type
            new Color('#ff8c69'), // Red-coral M-type
            new Color('#d6eeff'), // Crisp white F-type
            new Color('#ffd966')  // Golden giant
        ];

        const systems = [];
        const minSpacing = 12.2;
        const maxRadius = 104;

        // Place central homeworld star near origin for immediate visual anchor
        systems.push({
            id: 0,
            name: 'Nova Prime (Heimatwelt)',
            pos: new Vector3(0, 0.3, 0),
            radius: 1.55,
            color: new Color('#ffe299')
        });

        let attempts = 0;
        while (systems.length < count && attempts < 14000) {
            attempts++;
            const arm = Math.floor(rand() * 3);
            const t = Math.pow(rand(), 0.72);
            const r = 13 + t * (maxRadius - 13);
            const baseAngle = (arm / 3) * Math.PI * 2 + r * 0.036;
            const spread = (rand() - 0.5) * (0.95 + t * 0.65);
            const angle = baseAngle + spread;
            const x = Math.cos(angle) * r + (rand() - 0.5) * 14;
            const z = Math.sin(angle) * r + (rand() - 0.5) * 14;

            if (Math.abs(x) > 102 || Math.abs(z) > 102) {
                continue;
            }

            const minDist = attempts > 9000 ? 9.5 : minSpacing;
            const minDistSq = minDist * minDist;
            let tooClose = false;
            for (const existing of systems) {
                const dx = existing.pos.x - x;
                const dz = existing.pos.z - z;
                if (dx * dx + dz * dz < minDistSq) {
                    tooClose = true;
                    break;
                }
            }
            if (tooClose) {
                continue;
            }

            const idx = systems.length;
            const prefix = STAR_PREFIXES[idx % STAR_PREFIXES.length];
            const suffix = STAR_SUFFIXES[Math.floor(idx / STAR_PREFIXES.length) % STAR_SUFFIXES.length];
            const y = (rand() - 0.5) * 2.8;
            const radius = 0.72 + Math.pow(rand(), 1.6) * 0.78;
            const color = palette[Math.floor(rand() * palette.length)];

            systems.push({
                id: idx,
                name: `${prefix} ${suffix}`,
                pos: new Vector3(x, y, z),
                radius,
                color
            });
        }

        return systems;
    }

    /**
     * Builds a clean connected hyperlane graph linking each star to its 2 nearest neighbors
     * within jump range (~28 units) without duplicate edges.
     * @param {Array<{pos: Vector3, radius: number}>} systems Generated star list.
     * @returns {LineSegments}
     */
    buildHyperlanes(systems) {
        const edges = new Set();
        const positions = [];
        const maxJumpDist = 29;
        const maxJumpSq = maxJumpDist * maxJumpDist;
        const dir = new Vector3();

        for (let i = 0; i < systems.length; i++) {
            const a = systems[i];
            const nearest = [];
            for (let j = 0; j < systems.length; j++) {
                if (i === j) {
                    continue;
                }
                const dSq = a.pos.distanceToSquared(systems[j].pos);
                if (dSq <= maxJumpSq) {
                    nearest.push({j, dSq});
                }
            }
            nearest.sort((u, v) => u.dSq - v.dSq);
            const links = nearest.slice(0, 2);
            for (const {j} of links) {
                const key = i < j ? `${i}:${j}` : `${j}:${i}`;
                if (edges.has(key)) {
                    continue;
                }
                edges.add(key);
                const b = systems[j];
                dir.subVectors(b.pos, a.pos).normalize();
                const start = a.pos.clone().addScaledVector(dir, a.radius + 0.9);
                const end = b.pos.clone().addScaledVector(dir, -(b.radius + 0.9));
                positions.push(start.x, start.y, start.z, end.x, end.y, end.z);
            }
        }

        const geo = new BufferGeometry();
        geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
        const mat = new LineBasicMaterial({
            name: 'Hyperraum-Netz',
            color: 0x62caff,
            transparent: true,
            opacity: 0.28,
            depthWrite: false,
            fog: false,
            blending: AdditiveBlending
        });
        const lines = new LineSegments(geo, mat);
        lines.name = 'Hyperraum-Linien';
        lines.renderOrder = 7;
        lines.raycast = () => {};
        return lines;
    }

    /**
     * Builds the complete 150-star-system galaxy group (instanced cores, instanced halos, merged hyperlanes).
     * @returns {Group}
     */
    createGalaxyGroup() {
        const root = new Group();
        root.name = 'Galaxie-Karte (150 Systeme)';
        root.userData.isGalaxyMap = true;

        const systems = this.generateSystems(150);
        const count = systems.length;

        // 1. Instanced 3D star spheres (1 draw call, individually clickable via instanceId)
        const coreGeo = new SphereGeometry(1, 14, 10);
        const coreMat = new MeshBasicMaterial({
            name: 'Sternen-Kerne',
            color: 0xffffff,
            fog: false
        });
        const coreMesh = new InstancedMesh(coreGeo, coreMat, count);
        coreMesh.name = 'Sternensysteme (150)';
        coreMesh.renderOrder = 9;
        coreMesh.userData.interaction = {
            enabled: true,
            action: 'scene',
            target: 'planet-view',
            label: 'System öffnen'
        };
        coreMesh.userData.instanceLabels = systems.map((sys) => `${sys.name} · Planeten-Ansicht öffnen`);

        // 2. Instanced horizontal corona halos facing up toward the galaxy camera (1 draw call)
        const haloGeo = new PlaneGeometry(1, 1);
        haloGeo.rotateX(-Math.PI / 2);
        const haloMat = new MeshBasicMaterial({
            name: 'Sternen-Koronas',
            map: this.createCoronaTexture(),
            color: 0xffffff,
            transparent: true,
            opacity: 0.78,
            side: DoubleSide,
            depthWrite: false,
            fog: false,
            blending: AdditiveBlending
        });
        const haloMesh = new InstancedMesh(haloGeo, haloMat, count);
        haloMesh.name = 'Sternen-Koronas (150)';
        haloMesh.renderOrder = 8;
        haloMesh.raycast = () => {};

        const matrix = new Matrix4();
        const scaleVec = new Vector3();
        for (let i = 0; i < count; i++) {
            const sys = systems[i];
            scaleVec.setScalar(sys.radius);
            matrix.makeScale(scaleVec.x, scaleVec.y, scaleVec.z);
            matrix.setPosition(sys.pos);
            coreMesh.setMatrixAt(i, matrix);
            coreMesh.setColorAt(i, sys.color);

            const haloSize = sys.radius * 5.8;
            matrix.makeScale(haloSize, 1, haloSize);
            matrix.setPosition(sys.pos.x, sys.pos.y - 0.05, sys.pos.z);
            haloMesh.setMatrixAt(i, matrix);
            haloMesh.setColorAt(i, sys.color);
        }
        coreMesh.instanceMatrix.needsUpdate = true;
        haloMesh.instanceMatrix.needsUpdate = true;
        if (coreMesh.instanceColor) {
            coreMesh.instanceColor.needsUpdate = true;
        }
        if (haloMesh.instanceColor) {
            haloMesh.instanceColor.needsUpdate = true;
        }
        coreMesh.computeBoundingSphere();
        haloMesh.computeBoundingSphere();

        root.add(this.buildHyperlanes(systems));
        root.add(haloMesh);
        root.add(coreMesh);
        return root;
    }

}
