import {
    AdditiveBlending,
    BackSide,
    CanvasTexture,
    Color,
    DirectionalLight,
    DoubleSide,
    Group,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    RingGeometry,
    SphereGeometry,
    Sprite,
    SpriteMaterial,
    SRGBColorSpace
} from 'three';

/**
 * Procedural 3D planet detail scene object (Radius = 4.2 units, independent of galaxy scale).
 * Features a rotating textured terran world, independent cloud deck, atmospheric rim glow,
 * tilted planetary ring, orbiting moon, and distant star lighting for a Master-of-Orion-style
 * planet inspection screen.
 */
export class PlanetDetail {

    /**
     * Deterministic Mulberry32 PRNG for repeatable planet continents and cloud swirls.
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
     * Generates a rich 512x256 equirectangular terran planet surface texture (oceans, continents, deserts, ice caps).
     * @param {number} [seed=901] Surface seed.
     * @returns {CanvasTexture}
     */
    createPlanetSurfaceTexture(seed = 901) {
        const width = 512;
        const height = 256;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        const rand = this.createRng(seed);

        // Deep ocean base gradient
        const ocean = ctx.createLinearGradient(0, 0, 0, height);
        ocean.addColorStop(0.0, '#133d6e');
        ocean.addColorStop(0.25, '#0f4c8a');
        ocean.addColorStop(0.5, '#12639e');
        ocean.addColorStop(0.75, '#0f4c8a');
        ocean.addColorStop(1.0, '#133d6e');
        ctx.fillStyle = ocean;
        ctx.fillRect(0, 0, width, height);

        // Shallow turquoise coastal shelves
        for (let i = 0; i < 65; i++) {
            const x = rand() * width;
            const y = 32 + rand() * (height - 64);
            const rx = 20 + rand() * 54;
            const ry = 12 + rand() * 30;
            ctx.fillStyle = 'rgba(32, 138, 178, 0.35)';
            ctx.beginPath();
            ctx.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
            ctx.fill();
        }

        // Lush green + highland ochre continents
        for (let i = 0; i < 72; i++) {
            const x = rand() * width;
            const y = 34 + rand() * (height - 68);
            const rx = 14 + rand() * 42;
            const ry = 9 + rand() * 24;
            const pick = rand();
            ctx.fillStyle = pick > 0.42 ? '#2e7d52' : (pick > 0.16 ? '#768c48' : '#b29562');
            ctx.beginPath();
            ctx.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
            ctx.fill();
        }

        // Mountain ridges
        for (let i = 0; i < 45; i++) {
            const x = rand() * width;
            const y = 40 + rand() * (height - 80);
            ctx.fillStyle = 'rgba(92, 82, 68, 0.45)';
            ctx.beginPath();
            ctx.ellipse(x, y, 6 + rand() * 14, 3 + rand() * 8, rand() * Math.PI, 0, Math.PI * 2);
            ctx.fill();
        }

        // Polar ice caps
        ctx.fillStyle = 'rgba(232, 244, 255, 0.92)';
        ctx.fillRect(0, 0, width, 18);
        ctx.fillRect(0, height - 18, width, 18);
        for (let i = 0; i < 40; i++) {
            ctx.fillStyle = 'rgba(232, 244, 255, 0.65)';
            ctx.beginPath();
            ctx.ellipse(rand() * width, 18 + rand() * 8, 12 + rand() * 24, 3 + rand() * 6, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.ellipse(rand() * width, height - 18 - rand() * 8, 12 + rand() * 24, 3 + rand() * 6, 0, 0, Math.PI * 2);
            ctx.fill();
        }

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Generates a soft alpha cloud deck texture that rotates slightly faster than the planet surface.
     * @param {number} [seed=1337] Cloud seed.
     * @returns {CanvasTexture}
     */
    createCloudDeckTexture(seed = 1337) {
        const width = 512;
        const height = 256;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        const rand = this.createRng(seed);

        ctx.clearRect(0, 0, width, height);
        for (let i = 0; i < 150; i++) {
            const x = rand() * width;
            const y = 14 + rand() * (height - 28);
            const rx = 18 + rand() * 58;
            const ry = 4 + rand() * 14;
            const alpha = 0.08 + rand() * 0.24;
            ctx.fillStyle = `rgba(245, 250, 255, ${alpha.toFixed(2)})`;
            ctx.beginPath();
            ctx.ellipse(x, y, rx, ry, (rand() - 0.5) * 0.35, 0, Math.PI * 2);
            ctx.fill();
        }

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Generates a cratered rocky moon surface texture.
     * @returns {CanvasTexture}
     */
    createMoonTexture() {
        const width = 256;
        const height = 128;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        const rand = this.createRng(5512);

        ctx.fillStyle = '#9aa1ab';
        ctx.fillRect(0, 0, width, height);
        for (let i = 0; i < 95; i++) {
            const x = rand() * width;
            const y = rand() * height;
            const r = 2 + rand() * 11;
            ctx.fillStyle = rand() > 0.45 ? 'rgba(62, 68, 78, 0.35)' : 'rgba(218, 224, 232, 0.28)';
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
        }

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Generates a delicate translucent orbital ring texture.
     * @returns {CanvasTexture}
     */
    createRingTexture() {
        const size = 256;
        const half = size / 2;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        const grad = ctx.createRadialGradient(half, half, half * 0.56, half, half, half);
        grad.addColorStop(0.0, 'rgba(180, 225, 255, 0.0)');
        grad.addColorStop(0.18, 'rgba(170, 218, 255, 0.22)');
        grad.addColorStop(0.42, 'rgba(215, 235, 255, 0.38)');
        grad.addColorStop(0.55, 'rgba(120, 170, 215, 0.08)');
        grad.addColorStop(0.75, 'rgba(195, 225, 255, 0.28)');
        grad.addColorStop(1.0, 'rgba(195, 225, 255, 0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Generates a warm radial solar flare texture for the distant system sun.
     * @returns {CanvasTexture}
     */
    createSunGlowTexture() {
        const size = 256;
        const half = size / 2;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
        grad.addColorStop(0.0, 'rgba(255, 254, 244, 1.0)');
        grad.addColorStop(0.16, 'rgba(255, 214, 130, 0.85)');
        grad.addColorStop(0.45, 'rgba(255, 146, 56, 0.22)');
        grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Builds the complete rotating 3D Planet Detail assembly (planet radius = 4.2 units).
     * @returns {Group}
     */
    createPlanetGroup() {
        const root = new Group();
        root.name = 'Planeten-Großansicht (Nova Prime I)';
        root.userData.isPlanetDetail = true;

        const planetRadius = 4.2;
        const planetGroup = new Group();
        planetGroup.name = 'Planet-Körper';
        planetGroup.rotation.z = 0.24; // Axial tilt

        // 1. Textured terran globe
        const globe = new Mesh(
            new SphereGeometry(planetRadius, 48, 36),
            new MeshStandardMaterial({
                name: 'Planeten-Oberfläche',
                map: this.createPlanetSurfaceTexture(901),
                roughness: 0.68,
                metalness: 0.08,
                emissive: new Color('#091930'),
                emissiveIntensity: 0.35
            })
        );
        globe.name = 'Nova Prime I';
        globe.userData.spinSpeed = 0.09;
        planetGroup.add(globe);

        // 2. Slightly larger rotating cloud deck
        const clouds = new Mesh(
            new SphereGeometry(planetRadius * 1.028, 44, 32),
            new MeshStandardMaterial({
                name: 'Wolken-Deckschicht',
                map: this.createCloudDeckTexture(1337),
                transparent: true,
                opacity: 0.82,
                depthWrite: false,
                roughness: 0.92
            })
        );
        clouds.name = 'Wolken-Schicht';
        clouds.userData.spinSpeed = 0.135;
        planetGroup.add(clouds);

        // 3. Soft glowing atmospheric rim shell
        const atmosphere = new Mesh(
            new SphereGeometry(planetRadius * 1.085, 36, 28),
            new MeshBasicMaterial({
                name: 'Atmosphäre-Glühen',
                color: 0x4ec4ff,
                transparent: true,
                opacity: 0.22,
                side: BackSide,
                depthWrite: false,
                fog: false,
                blending: AdditiveBlending
            })
        );
        atmosphere.name = 'Atmosphäre';
        planetGroup.add(atmosphere);

        // 4. Delicate tilted orbital ring
        const ringGeo = new RingGeometry(planetRadius * 1.38, planetRadius * 1.98, 72);
        ringGeo.rotateX(-Math.PI / 2);
        const ring = new Mesh(
            ringGeo,
            new MeshBasicMaterial({
                name: 'Orbital-Ring',
                map: this.createRingTexture(),
                transparent: true,
                opacity: 0.72,
                side: DoubleSide,
                depthWrite: false,
                fog: false,
                blending: AdditiveBlending
            })
        );
        ring.name = 'Planetenring';
        ring.rotation.x = 0.16;
        planetGroup.add(ring);

        root.add(planetGroup);

        // 5. Orbiting moon
        const moonPivot = new Group();
        moonPivot.name = 'Mond-Orbit';
        moonPivot.userData.baseAngle = 0.7;
        moonPivot.userData.orbitSpeed = 0.11;
        moonPivot.rotation.y = 0.7;
        moonPivot.rotation.z = 0.12;

        const moon = new Mesh(
            new SphereGeometry(0.82, 28, 20),
            new MeshStandardMaterial({
                name: 'Mond-Oberfläche',
                map: this.createMoonTexture(),
                roughness: 0.88,
                metalness: 0.04,
                emissive: new Color('#0e1420'),
                emissiveIntensity: 0.25
            })
        );
        moon.name = 'Luna Minor';
        moon.position.set(8.6, 0.3, 0);
        moon.userData.spinSpeed = 0.14;
        moonPivot.add(moon);
        root.add(moonPivot);

        // 6. Distant glowing sun + directional sunlight for crisp day/night terminator
        const sunSprite = new Sprite(new SpriteMaterial({
            map: this.createSunGlowTexture(),
            color: 0xffffff,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            fog: false,
            blending: AdditiveBlending
        }));
        sunSprite.name = 'System-Sonne';
        sunSprite.position.set(22, 11, -18);
        sunSprite.scale.set(16, 16, 1);
        sunSprite.raycast = () => {};
        root.add(sunSprite);

        const sunLight = new DirectionalLight(0xfff1d6, 3.2);
        sunLight.name = 'Sonnen-Beleuchtung';
        sunLight.position.set(22, 11, -18);
        root.add(sunLight);

        return root;
    }

    /**
     * Checks whether a scene subtree contains a visible animated PlanetDetail object.
     * @param {import('three').Object3D | null | undefined} root Props group or scene root.
     * @returns {boolean}
     */
    static hasVisiblePlanet(root) {
        if (!root || !root.visible) {
            return false;
        }
        for (const child of root.children ?? []) {
            if (!child.visible) {
                continue;
            }
            if (child.userData?.projectAsset === 'planet-detail' || child.userData?.isPlanetDetail) {
                return true;
            }
            for (const sub of child.children ?? []) {
                if (sub.visible && sub.userData?.isPlanetDetail) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Advances smooth planet, cloud-deck, and moon rotation for all visible PlanetDetail nodes.
     * @param {import('three').Object3D | null | undefined} root Props group or scene root.
     * @param {number} timeSeconds Elapsed animation time in seconds.
     */
    static animateObjectTree(root, timeSeconds) {
        if (!root || !root.visible) {
            return;
        }
        for (const child of root.children ?? []) {
            if (!child.visible) {
                continue;
            }
            const isPlanet = child.userData?.projectAsset === 'planet-detail'
                || child.children?.some((sub) => sub.userData?.isPlanetDetail);
            if (!isPlanet) {
                continue;
            }
            child.traverse((node) => {
                if (typeof node.userData?.orbitSpeed === 'number') {
                    node.rotation.y = (node.userData.baseAngle ?? 0) + timeSeconds * node.userData.orbitSpeed;
                }
                if (typeof node.userData?.spinSpeed === 'number') {
                    node.rotation.y = timeSeconds * node.userData.spinSpeed;
                }
            });
        }
    }

}
