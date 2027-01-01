import {
    AdditiveBlending,
    CanvasTexture,
    Color,
    CylinderGeometry,
    DoubleSide,
    Group,
    Mesh,
    MeshBasicMaterial,
    MeshStandardMaterial,
    PointLight,
    RingGeometry,
    SphereGeometry,
    Sprite,
    SpriteMaterial,
    SRGBColorSpace,
    Vector3
} from 'three';

/**
 * Procedural 3D test solar system and mini galaxy cluster placed on the Y = 0 ecliptic plane
 * above volumetric nebula clouds. Includes a glowing sun with corona halo, 4 textured orbiting
 * planets (terran, arid, ringed gas giant, ice), neighboring stars, and subtle hyperlane links.
 */
export class StarSystem {
    /**
     * Deterministic Mulberry32 PRNG for repeatable planet surface textures.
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
     * Generates a soft radial glowing corona texture with subtle optical spikes for 3D suns.
     * @param {string} innerColor CSS color for bright core.
     * @param {string} midColor CSS color for mid corona glow.
     * @param {string} outerColor CSS color for outer atmospheric falloff.
     * @returns {CanvasTexture}
     */
    createStarHaloTexture(innerColor, midColor, outerColor) {
        const size = 256;
        const half = size / 2;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
        grad.addColorStop(0.0, innerColor);
        grad.addColorStop(0.16, midColor);
        grad.addColorStop(0.42, outerColor);
        grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        // Subtle horizontal + vertical optical star flares
        ctx.save();
        ctx.translate(half, half);
        for (const angle of [0, Math.PI / 2]) {
            ctx.save();
            ctx.rotate(angle);
            const spike = ctx.createLinearGradient(-half, 0, half, 0);
            spike.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
            spike.addColorStop(0.38, outerColor);
            spike.addColorStop(0.5, innerColor);
            spike.addColorStop(0.62, outerColor);
            spike.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = spike;
            ctx.fillRect(-half, -1.6, size, 3.2);
            ctx.restore();
        }
        ctx.restore();

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Generates a procedural equirectangular canvas texture for suns and distinct planet archetypes.
     * @param {'sun' | 'terran' | 'arid' | 'gas' | 'ice'} style Visual archetype.
     * @param {number} seed Seed for surface details.
     * @returns {CanvasTexture}
     */
    createBodyTexture(style, seed) {
        const width = 256;
        const height = 128;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        const rand = this.createRng(seed);

        if (style === 'sun') {
            const bg = ctx.createLinearGradient(0, 0, 0, height);
            bg.addColorStop(0, '#ffae38');
            bg.addColorStop(0.5, '#fff0b3');
            bg.addColorStop(1, '#ff9824');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, width, height);
            for (let i = 0; i < 160; i++) {
                const x = rand() * width;
                const y = rand() * height;
                const r = 4 + rand() * 18;
                ctx.fillStyle = rand() > 0.45 ? 'rgba(255, 250, 215, 0.32)' : 'rgba(235, 110, 20, 0.28)';
                ctx.beginPath();
                ctx.arc(x, y, r, 0, Math.PI * 2);
                ctx.fill();
            }
        } else if (style === 'terran') {
            ctx.fillStyle = '#154b8a';
            ctx.fillRect(0, 0, width, height);
            // Continents
            for (let i = 0; i < 48; i++) {
                const x = rand() * width;
                const y = 18 + rand() * (height - 36);
                const rx = 10 + rand() * 28;
                const ry = 6 + rand() * 16;
                ctx.fillStyle = rand() > 0.35 ? '#2f8a57' : '#85784d';
                ctx.beginPath();
                ctx.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
                ctx.fill();
            }
            // Polar ice caps
            ctx.fillStyle = 'rgba(235, 246, 255, 0.85)';
            ctx.fillRect(0, 0, width, 11);
            ctx.fillRect(0, height - 11, width, 11);
            // Cloud wisps
            for (let i = 0; i < 55; i++) {
                ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
                ctx.beginPath();
                ctx.ellipse(rand() * width, rand() * height, 14 + rand() * 26, 2 + rand() * 5, 0, 0, Math.PI * 2);
                ctx.fill();
            }
        } else if (style === 'arid') {
            const bg = ctx.createLinearGradient(0, 0, 0, height);
            bg.addColorStop(0, '#a85a32');
            bg.addColorStop(0.5, '#d1824b');
            bg.addColorStop(1, '#8c4324');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, width, height);
            for (let i = 0; i < 80; i++) {
                ctx.fillStyle = rand() > 0.5 ? 'rgba(90, 32, 16, 0.26)' : 'rgba(240, 185, 130, 0.22)';
                ctx.beginPath();
                ctx.ellipse(rand() * width, rand() * height, 6 + rand() * 18, 4 + rand() * 10, rand() * Math.PI, 0, Math.PI * 2);
                ctx.fill();
            }
        } else if (style === 'gas') {
            const bands = ['#d9b382', '#b87d4b', '#e8cda4', '#9c643b', '#cfa06e', '#7d4d2e', '#e3c090'];
            let y = 0;
            while (y < height) {
                const h = 5 + rand() * 12;
                ctx.fillStyle = bands[Math.floor(rand() * bands.length)];
                ctx.fillRect(0, y, width, h + 1);
                y += h;
            }
            // Storm ovals
            for (let i = 0; i < 18; i++) {
                ctx.fillStyle = 'rgba(255, 232, 200, 0.28)';
                ctx.beginPath();
                ctx.ellipse(rand() * width, 20 + rand() * (height - 40), 10 + rand() * 20, 3 + rand() * 5, 0, 0, Math.PI * 2);
                ctx.fill();
            }
        } else {
            const bg = ctx.createLinearGradient(0, 0, 0, height);
            bg.addColorStop(0, '#d8f0ff');
            bg.addColorStop(0.5, '#7db7db');
            bg.addColorStop(1, '#c4e6fa');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, width, height);
            for (let i = 0; i < 65; i++) {
                ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 255, 255, 0.35)' : 'rgba(42, 92, 138, 0.25)';
                ctx.beginPath();
                ctx.ellipse(rand() * width, rand() * height, 10 + rand() * 24, 3 + rand() * 7, rand() * 0.4, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Generates a soft concentric planetary ring texture for the gas giant.
     * @returns {CanvasTexture}
     */
    createPlanetaryRingTexture() {
        const size = 256;
        const half = size / 2;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        const grad = ctx.createRadialGradient(half, half, half * 0.48, half, half, half);
        grad.addColorStop(0.0, 'rgba(235, 205, 165, 0.0)');
        grad.addColorStop(0.14, 'rgba(235, 205, 165, 0.55)');
        grad.addColorStop(0.32, 'rgba(195, 155, 115, 0.72)');
        grad.addColorStop(0.45, 'rgba(120, 90, 65, 0.18)');
        grad.addColorStop(0.62, 'rgba(225, 198, 162, 0.65)');
        grad.addColorStop(0.84, 'rgba(185, 158, 128, 0.35)');
        grad.addColorStop(1.0, 'rgba(185, 158, 128, 0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    /**
     * Builds a thin glowing circular orbit path in the XZ plane.
     * @param {number} radius Orbit radius in meters.
     * @param {number} [color=0x7ad2ff] Hex color.
     * @param {number} [opacity=0.22] Ring opacity.
     * @returns {Mesh}
     */
    createOrbitRing(radius, color = 0x7ad2ff, opacity = 0.22) {
        const halfWidth = Math.max(0.025, radius * 0.0045);
        const geo = new RingGeometry(radius - halfWidth, radius + halfWidth, 96);
        geo.rotateX(-Math.PI / 2);
        const mat = new MeshBasicMaterial({
            name: 'Orbit-Ring',
            color,
            transparent: true,
            opacity,
            side: DoubleSide,
            depthWrite: false,
            fog: false,
            blending: AdditiveBlending
        });
        const ring = new Mesh(geo, mat);
        ring.name = `Orbit (${radius.toFixed(1)} m)`;
        ring.renderOrder = 8;
        return ring;
    }

    /**
     * Builds a sleek glowing hyperlane cylinder connecting two star system centers.
     * @param {Vector3} from Start position.
     * @param {Vector3} to End position.
     * @param {number} trimStart Distance to pull back from start star core.
     * @param {number} trimEnd Distance to pull back from end star core.
     * @param {number} [color=0x5ecfff] Hex tint.
     * @returns {Mesh}
     */
    createHyperlane(from, to, trimStart, trimEnd, color = 0x5ecfff) {
        const dir = new Vector3().subVectors(to, from);
        const totalLength = dir.length();
        const safeLength = Math.max(0.5, totalLength - trimStart - trimEnd);
        dir.normalize();

        const start = from.clone().addScaledVector(dir, trimStart);
        const mid = start.clone().addScaledVector(dir, safeLength * 0.5);

        const geo = new CylinderGeometry(0.055, 0.055, safeLength, 8, 1, true);
        const mat = new MeshBasicMaterial({
            name: 'Hyperraum-Route',
            color,
            transparent: true,
            opacity: 0.42,
            depthWrite: false,
            fog: false,
            blending: AdditiveBlending
        });
        const beam = new Mesh(geo, mat);
        beam.name = 'Hyperraum-Verbindung';
        beam.position.copy(mid);
        beam.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir);
        beam.renderOrder = 9;
        return beam;
    }

    /**
     * Creates a luminous 3D star sphere with additive corona halo sprite.
     * @param {object} spec Star parameters.
     * @param {string} spec.name Node name.
     * @param {number} spec.radius Sphere radius.
     * @param {number} spec.coreHex Core emissive color.
     * @param {string} spec.haloInner Inner RGBA.
     * @param {string} spec.haloMid Mid RGBA.
     * @param {string} spec.haloOuter Outer RGBA.
     * @param {number} spec.haloScale Corona sprite size.
     * @param {boolean} [spec.textured=false] Whether to apply granulated solar surface texture.
     * @returns {Group}
     */
    createStarNode({name, radius, coreHex, haloInner, haloMid, haloOuter, haloScale, textured = false}) {
        const group = new Group();
        group.name = name;

        const coreGeo = new SphereGeometry(radius, 32, 24);
        const coreMat = new MeshBasicMaterial({
            name: `${name}-Kern`,
            color: textured ? 0xffffff : coreHex,
            map: textured ? this.createBodyTexture('sun', 404) : null,
            fog: false
        });
        const core = new Mesh(coreGeo, coreMat);
        core.name = `${name}-Kugel`;
        core.userData.spinSpeed = 0.06;
        group.add(core);

        const haloTex = this.createStarHaloTexture(haloInner, haloMid, haloOuter);
        const haloMat = new SpriteMaterial({
            map: haloTex,
            color: 0xffffff,
            transparent: true,
            opacity: 0.95,
            depthWrite: false,
            fog: false,
            blending: AdditiveBlending
        });
        const halo = new Sprite(haloMat);
        halo.name = `${name}-Korona`;
        halo.scale.set(haloScale, haloScale, 1);
        halo.renderOrder = 10;
        group.add(halo);

        return group;
    }

    /**
     * Builds the complete procedural test solar system and neighboring star cluster on Y = 0.
     * @returns {Group}
     */
    createSystemGroup() {
        const root = new Group();
        root.name = 'Test-Sonnensystem';
        root.userData.isStarSystem = true;

        // 1. Central Sun + warm illumination light for planets
        const centralSun = this.createStarNode({
            name: 'Sonne (Nova Prime)',
            radius: 2.05,
            coreHex: 0xffe4a0,
            haloInner: 'rgba(255, 253, 240, 1.0)',
            haloMid: 'rgba(255, 198, 102, 0.72)',
            haloOuter: 'rgba(255, 128, 42, 0.16)',
            haloScale: 13.5,
            textured: true
        });
        root.add(centralSun);

        const sunLight = new PointLight(0xffe6c2, 42, 55, 1.35);
        sunLight.name = 'Sonnenlicht';
        sunLight.position.set(0, 0.6, 0);
        root.add(sunLight);

        // 2. Four textured orbiting planets around the central sun
        const planetSpecs = [
            {
                name: 'Nova I (Terran)',
                style: 'terran',
                seed: 101,
                orbit: 5.4,
                radius: 0.68,
                angle: 0.65,
                orbitSpeed: 0.085,
                spinSpeed: 0.35,
                roughness: 0.62,
                atmosphere: 0x56bfff
            },
            {
                name: 'Nova II (Wüstenwelt)',
                style: 'arid',
                seed: 202,
                orbit: 8.8,
                radius: 0.56,
                angle: 2.55,
                orbitSpeed: 0.055,
                spinSpeed: 0.28,
                roughness: 0.84
            },
            {
                name: 'Nova III (Gasriese)',
                style: 'gas',
                seed: 303,
                orbit: 13.2,
                radius: 1.15,
                angle: 4.35,
                orbitSpeed: 0.032,
                spinSpeed: 0.45,
                roughness: 0.72,
                hasRing: true
            },
            {
                name: 'Nova IV (Eiswelt)',
                style: 'ice',
                seed: 404,
                orbit: 17.8,
                radius: 0.62,
                angle: 5.65,
                orbitSpeed: 0.02,
                spinSpeed: 0.22,
                roughness: 0.48,
                atmosphere: 0x9be2ff
            }
        ];

        for (const spec of planetSpecs) {
            root.add(this.createOrbitRing(spec.orbit));

            const pivot = new Group();
            pivot.name = `${spec.name}-Orbit`;
            pivot.rotation.y = spec.angle;
            pivot.userData.baseAngle = spec.angle;
            pivot.userData.orbitSpeed = spec.orbitSpeed;

            const planetGeo = new SphereGeometry(spec.radius, 28, 22);
            const planetMat = new MeshStandardMaterial({
                name: `${spec.name}-Oberfläche`,
                map: this.createBodyTexture(spec.style, spec.seed),
                roughness: spec.roughness,
                metalness: 0.06,
                emissive: new Color(0x132036),
                emissiveIntensity: 0.35
            });
            const planet = new Mesh(planetGeo, planetMat);
            planet.name = spec.name;
            planet.position.set(spec.orbit, 0, 0);
            planet.userData.spinSpeed = spec.spinSpeed;
            pivot.add(planet);

            if (spec.atmosphere) {
                const atmoGeo = new SphereGeometry(spec.radius * 1.1, 24, 18);
                const atmoMat = new MeshBasicMaterial({
                    name: `${spec.name}-Atmosphäre`,
                    color: spec.atmosphere,
                    transparent: true,
                    opacity: 0.16,
                    depthWrite: false,
                    blending: AdditiveBlending
                });
                const atmo = new Mesh(atmoGeo, atmoMat);
                atmo.name = 'Atmosphäre';
                planet.add(atmo);
            }

            if (spec.hasRing) {
                const ringGeo = new RingGeometry(spec.radius * 1.4, spec.radius * 2.35, 64);
                ringGeo.rotateX(-Math.PI / 2);
                const ringMat = new MeshBasicMaterial({
                    name: 'Planetenring',
                    map: this.createPlanetaryRingTexture(),
                    transparent: true,
                    opacity: 0.85,
                    side: DoubleSide,
                    depthWrite: false
                });
                const ring = new Mesh(ringGeo, ringMat);
                ring.name = 'Ring-System';
                ring.rotation.x = 0.36;
                ring.rotation.z = -0.22;
                planet.add(ring);
            }

            root.add(pivot);
        }

        // 3. Neighboring star systems on the galaxy plane to preview hyperlane network look
        const neighbors = [
            {
                name: 'Vega-Sektor (Blauer Riese)',
                pos: new Vector3(26, 1.2, -13),
                radius: 1.35,
                coreHex: 0xdff5ff,
                haloInner: 'rgba(245, 252, 255, 1.0)',
                haloMid: 'rgba(110, 205, 255, 0.72)',
                haloOuter: 'rgba(42, 130, 255, 0.16)',
                haloScale: 10.5,
                orbitRadius: 4.2,
                planetStyle: 'ice'
            },
            {
                name: 'Antares-Sektor (Roter Stern)',
                pos: new Vector3(-26, -0.8, -11),
                radius: 1.2,
                coreHex: 0xffd1b0,
                haloInner: 'rgba(255, 245, 232, 1.0)',
                haloMid: 'rgba(255, 136, 76, 0.72)',
                haloOuter: 'rgba(215, 64, 32, 0.16)',
                haloScale: 9.5,
                orbitRadius: 3.6,
                planetStyle: 'arid'
            },
            {
                name: 'Lyra-Sektor (Goldener Zwerg)',
                pos: new Vector3(-18, 0.5, 16),
                radius: 0.95,
                coreHex: 0xfff0c4,
                haloInner: 'rgba(255, 252, 240, 1.0)',
                haloMid: 'rgba(255, 215, 128, 0.65)',
                haloOuter: 'rgba(210, 155, 64, 0.14)',
                haloScale: 8.0,
                orbitRadius: 3.0,
                planetStyle: 'terran'
            }
        ];

        const centerPos = new Vector3(0, 0, 0);
        for (let i = 0; i < neighbors.length; i++) {
            const n = neighbors[i];
            const sector = new Group();
            sector.name = n.name;
            sector.position.copy(n.pos);

            sector.add(this.createStarNode(n));
            sector.add(this.createOrbitRing(n.orbitRadius, 0x7ad2ff, 0.18));

            const miniPivot = new Group();
            miniPivot.userData.baseAngle = 1.2 + i * 2.1;
            miniPivot.userData.orbitSpeed = 0.06 + i * 0.015;
            miniPivot.rotation.y = miniPivot.userData.baseAngle;

            const miniPlanet = new Mesh(
                new SphereGeometry(0.42, 20, 16),
                new MeshStandardMaterial({
                    name: `${n.name}-Planet`,
                    map: this.createBodyTexture(n.planetStyle, 700 + i * 31),
                    roughness: 0.65,
                    emissive: new Color(0x1b2b44),
                    emissiveIntensity: 0.45
                })
            );
            miniPlanet.position.set(n.orbitRadius, 0, 0);
            miniPlanet.userData.spinSpeed = 0.3;
            miniPivot.add(miniPlanet);
            sector.add(miniPivot);

            root.add(sector);

            // Sleek glowing hyperlane between central sun and neighbor star
            root.add(this.createHyperlane(centerPos, n.pos, 3.2, n.radius + 1.4, 0x62d4ff));
        }

        // Cross-link between Antares and Lyra for a true galaxy constellation feel
        root.add(this.createHyperlane(neighbors[1].pos, neighbors[2].pos, 2.5, 2.2, 0x52a8e8));

        return root;
    }

    /**
     * Checks whether a scene subtree contains at least one visible animated StarSystem prop.
     * @param {import('three').Object3D | null | undefined} root Props group or scene root.
     * @returns {boolean}
     */
    static hasVisibleSystem(root) {
        if (!root || !root.visible) {
            return false;
        }
        for (const child of root.children ?? []) {
            if (!child.visible) {
                continue;
            }
            if (child.userData?.projectAsset === 'star-system' || child.userData?.isStarSystem) {
                return true;
            }
            for (const sub of child.children ?? []) {
                if (sub.visible && sub.userData?.isStarSystem) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Advances gentle orbital motion and axial planet rotation for all visible StarSystem nodes.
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
            const isSystem = child.userData?.projectAsset === 'star-system'
                || child.children?.some((sub) => sub.userData?.isStarSystem);
            if (!isSystem) {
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
