import {
    AdditiveBlending,
    BackSide,
    CanvasTexture,
    Group,
    Mesh,
    SphereGeometry,
    Sprite,
    SpriteMaterial,
    SRGBColorSpace
} from 'three';
import {MeshBasicNodeMaterial} from 'three/webgpu';
import {
    abs,
    clamp,
    dot,
    float,
    floor,
    Fn,
    fract,
    length,
    mix,
    normalize,
    positionLocal,
    pow,
    sin,
    smoothstep,
    uniform,
    vec3,
    vec4
} from 'three/tsl';

/**
 * Deep cosmic space backdrop providing a pitch-black starfield sky-dome with 3 procedural GPU
 * pinpoint star layers, luminous colored bloom-halo hero stars, and an optional subtle ambient
 * background nebula tint (default 0 so volumetric 3D NebulaCloud objects can be freely stacked).
 */
export class SpaceBackdrop {
    stars = true;
    nebulaOpacity = 0.0;
    starGlow = 1.15;
    /** @type {Group | null} */
    group = null;
    /** @type {Mesh | null} */
    skyDome = null;
    /** @type {Array<{sprite: Sprite, baseOpacity: number, baseScale: number}>} */
    heroStars = [];
    /** @type {CanvasTexture[]} */
    textures = [];
    /** @type {ReturnType<typeof uniform> | null} */
    uNebulaIntensity = null;
    /** @type {ReturnType<typeof uniform> | null} */
    uStarsEnabled = null;
    /** @type {ReturnType<typeof uniform> | null} */
    uStarGlow = null;

    /**
     * Deterministic PRNG so the cosmic hero stars stay identical across reloads and exports.
     * @param {number} seed Initial seed.
     * @returns {() => number}
     */
    createRng(seed) {
        let a = seed >>> 0;
        return () => {
            a |= 0;
            a = (a + 0x6d2b79f5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    /**
     * Creates a crisp glowing hero star texture with subtle 4-point optical diffraction spikes.
     * @returns {CanvasTexture}
     */
    createHeroStarTexture() {
        const size = 128;
        const half = size / 2;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
        grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
        grad.addColorStop(0.08, 'rgba(240, 248, 255, 0.92)');
        grad.addColorStop(0.22, 'rgba(155, 205, 255, 0.30)');
        grad.addColorStop(0.55, 'rgba(80, 140, 210, 0.06)');
        grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        ctx.save();
        ctx.translate(half, half);
        for (const angle of [0, Math.PI / 2]) {
            ctx.save();
            ctx.rotate(angle);
            const spike = ctx.createLinearGradient(-half, 0, half, 0);
            spike.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
            spike.addColorStop(0.41, 'rgba(205, 232, 255, 0.16)');
            spike.addColorStop(0.5, 'rgba(255, 255, 255, 0.80)');
            spike.addColorStop(0.59, 'rgba(205, 232, 255, 0.16)');
            spike.addColorStop(1.0, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = spike;
            ctx.fillRect(-half, -0.85, size, 1.7);
            ctx.restore();
        }
        ctx.restore();

        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.needsUpdate = true;
        this.textures.push(texture);
        return texture;
    }

    /**
     * Builds the seamless 3D GPU TSL procedural space sky-dome (WebGPU & WebGL2 compatible)
     * with crisp multi-octave smoky nebula clouds, dark interstellar dust lanes, and 3 layers
     * of razor-sharp procedural pinpoint stars.
     * @returns {MeshBasicNodeMaterial}
     */
    createNebulaSkyMaterial() {
        const uNebulaIntensity = uniform(this.nebulaOpacity);
        const uStarsEnabled = uniform(this.stars ? 1.0 : 0.0);
        const uStarGlow = uniform(this.starGlow);
        this.uNebulaIntensity = uNebulaIntensity;
        this.uStarsEnabled = uStarsEnabled;
        this.uStarGlow = uStarGlow;

        const hash31 = Fn(([p]) => {
            const h = dot(p, vec3(127.1, 311.7, 74.7));
            return fract(sin(h).mul(43758.5453123));
        });

        const hash33 = Fn(([p]) => {
            const h1 = fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453));
            const h2 = fract(sin(dot(p, vec3(269.5, 183.3, 246.1))).mul(43758.5453));
            const h3 = fract(sin(dot(p, vec3(113.5, 271.9, 124.6))).mul(43758.5453));
            return vec3(h1, h2, h3);
        });

        const noise3 = Fn(([p]) => {
            const i = floor(p);
            const f = fract(p);
            const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));

            const n000 = hash31(i.add(vec3(0.0, 0.0, 0.0)));
            const n100 = hash31(i.add(vec3(1.0, 0.0, 0.0)));
            const n010 = hash31(i.add(vec3(0.0, 1.0, 0.0)));
            const n110 = hash31(i.add(vec3(1.0, 1.0, 0.0)));
            const n001 = hash31(i.add(vec3(0.0, 0.0, 1.0)));
            const n101 = hash31(i.add(vec3(1.0, 0.0, 1.0)));
            const n011 = hash31(i.add(vec3(0.0, 1.0, 1.0)));
            const n111 = hash31(i.add(vec3(1.0, 1.0, 1.0)));

            const nx00 = mix(n000, n100, u.x);
            const nx10 = mix(n010, n110, u.x);
            const nx01 = mix(n001, n101, u.x);
            const nx11 = mix(n011, n111, u.x);
            const nxy0 = mix(nx00, nx10, u.y);
            const nxy1 = mix(nx01, nx11, u.y);
            return mix(nxy0, nxy1, u.z);
        });

        // 6-octave crisp fractal Brownian motion for fine smoky nebula filaments
        const fbm6 = Fn(([p]) => {
            const v0 = noise3(p).mul(0.45);
            const v1 = noise3(p.mul(2.07).add(vec3(13.1, 7.7, 5.3))).mul(0.24);
            const v2 = noise3(p.mul(4.19).add(vec3(27.4, 19.2, 11.8))).mul(0.14);
            const v3 = noise3(p.mul(8.41).add(vec3(5.9, 31.6, 23.1))).mul(0.085);
            const v4 = noise3(p.mul(16.83).add(vec3(41.2, 11.4, 37.9))).mul(0.05);
            const v5 = noise3(p.mul(33.17).add(vec3(17.6, 53.2, 8.7))).mul(0.03);
            return v0.add(v1).add(v2).add(v3).add(v4).add(v5);
        });

        // 4-octave medium FBM for domain warp & color pockets
        const fbm4 = Fn(([p]) => {
            const v0 = noise3(p).mul(0.50);
            const v1 = noise3(p.mul(2.11).add(vec3(9.3, 17.1, 4.7))).mul(0.26);
            const v2 = noise3(p.mul(4.29).add(vec3(21.4, 6.2, 29.8))).mul(0.15);
            const v3 = noise3(p.mul(8.61).add(vec3(33.7, 24.5, 12.1))).mul(0.08);
            return v0.add(v1).add(v2).add(v3);
        });

        // Procedural razor-sharp 3D cellular pinpoint star layer
        const starFieldLayer = Fn(([dir, scale, threshold, sharpness]) => {
            const p = dir.mul(scale);
            const cell = floor(p);
            const local = fract(p);
            const rnd = hash33(cell);
            const starPos = vec3(0.22).add(rnd.mul(0.56));
            const dist = length(local.sub(starPos));
            const exists = smoothstep(threshold, 1.0, rnd.x);
            const core = smoothstep(sharpness, 0.0, dist);
            const sparkle = pow(core, 2.2).mul(exists);
            // Spectral tint: cool blue-white, neutral white, warm pale gold
            const tintCool = vec3(0.70, 0.88, 1.0);
            const tintWarm = vec3(1.0, 0.84, 0.64);
            const starTint = mix(tintCool, tintWarm, rnd.y);
            return starTint.mul(sparkle).mul(float(0.35).add(rnd.z.mul(0.95)));
        });

        const material = new MeshBasicNodeMaterial({
            name: 'Weltraum-Nebel-Skybox',
            side: BackSide,
            depthWrite: false,
            fog: false
        });

        material.colorNode = Fn(() => {
            const dir = normalize(positionLocal);

            // Diagonal galactic nebula belt across the sky (dark void stays prominent around it)
            const bandAxis = normalize(vec3(0.42, 0.68, -0.60));
            const bandDist = abs(dot(dir, bandAxis));
            const galacticBelt = smoothstep(0.78, 0.04, bandDist);

            // Multi-scale domain-warped 3D coordinates for wispy, turbulent smoky gas clouds
            const pBase = dir.mul(4.2).add(vec3(2.3, -1.4, 3.1));
            const qx = fbm4(pBase);
            const qy = fbm4(pBase.add(vec3(5.2, 1.3, 2.8)));
            const qz = fbm4(pBase.add(vec3(2.4, 6.7, 4.1)));
            const warp = vec3(qx, qy, qz).sub(0.5).mul(1.35);

            const pWarped = pBase.add(warp);
            const smokeMain = fbm6(pWarped);
            const smokeFine = fbm6(pWarped.mul(2.35).add(vec3(7.1, -4.3, 9.2)));

            // Ridged wispy tendrils (gives crisp smoky cosmic cloud edges instead of soft blobs)
            const wispRidge = float(1.0).sub(abs(smokeFine.sub(0.5).mul(2.0)));
            const wispMask = pow(clamp(wispRidge, 0.0, 1.0), 2.8);

            // Regional color pockets (subtle teal-sapphire + dusty bronze-amber + hints of deep indigo)
            const warmPocket = fbm4(dir.mul(3.1).add(vec3(-4.2, 2.6, -2.1)).add(warp.mul(0.65)));
            const violetPocket = fbm4(dir.mul(3.6).add(vec3(6.1, -3.8, 1.9)).add(warp.mul(0.55)));

            // Dark interstellar dust lanes carving contrast across the clouds
            const dustSample = fbm6(pWarped.mul(1.65).add(vec3(11.3, -6.7, 4.2)));
            const dustVein = smoothstep(0.56, 0.80, float(1.0).sub(abs(dustSample.sub(0.49).mul(2.0))));

            // Keep ~60% of the sky deep dark space, concentrating detailed smoky clouds in organic clusters
            const cloudEnvelope = smoothstep(0.38, 0.78, smokeMain).mul(mix(0.28, 1.05, galacticBelt));
            const fineVeil = cloudEnvelope.mul(mix(0.55, 1.45, wispMask));
            const cyanFilaments = pow(smoothstep(0.48, 0.84, smokeMain.mul(0.58).add(wispMask.mul(0.55))), 1.75)
                .mul(mix(0.25, 1.0, galacticBelt));
            const amberVeil = pow(smoothstep(0.54, 0.86, warmPocket.mul(0.72).add(smokeFine.mul(0.32))), 1.9)
                .mul(mix(0.3, 1.05, galacticBelt));
            const indigoVeil = smoothstep(0.52, 0.84, violetPocket).mul(cloudEnvelope).mul(0.65);

            // Restrained, atmospheric Master of Orion: Conquer the Stars linear RGB palette
            const voidSpace = vec3(0.0014, 0.0024, 0.0062);
            const deepSapphire = vec3(0.008, 0.028, 0.075);
            const smokyTeal = vec3(0.018, 0.088, 0.145);
            const luminousCyan = vec3(0.065, 0.21, 0.29);
            const dustyAmber = vec3(0.145, 0.062, 0.016);
            const warmGoldWisp = vec3(0.34, 0.18, 0.055);
            const deepViolet = vec3(0.048, 0.015, 0.082);

            const c0 = voidSpace.add(deepSapphire.mul(cloudEnvelope));
            const c1 = c0.add(smokyTeal.mul(fineVeil).mul(0.85));
            const c2 = c1.add(luminousCyan.mul(cyanFilaments).mul(0.72));
            const c3 = c2.add(dustyAmber.mul(amberVeil).mul(0.92));
            const c4 = c3.add(warmGoldWisp.mul(amberVeil.mul(wispMask)).mul(0.65));
            const c5 = c4.add(deepViolet.mul(indigoVeil));

            // Carve dark cosmic dust veins for deep space depth
            const nebulaCarved = mix(c5, voidSpace.mul(0.55), dustVein.mul(cloudEnvelope).mul(0.82));
            const skyBase = mix(voidSpace, nebulaCarved, clamp(uNebulaIntensity, 0.0, 1.5));

            // Three razor-sharp procedural star layers (dense dust stars + medium stars + bright colored stars)
            const starsFine = starFieldLayer(dir, float(190.0), float(0.74), float(0.16)).mul(0.58);
            const starsMid = starFieldLayer(dir.add(vec3(0.17, -0.23, 0.31)), float(105.0), float(0.82), float(0.15)).mul(1.0);
            const starsBright = starFieldLayer(dir.add(vec3(-0.41, 0.29, -0.19)), float(48.0), float(0.90), float(0.14)).mul(1.65);
            const starSum = starsFine.add(starsMid).add(starsBright).mul(uStarsEnabled).mul(uStarGlow);

            return vec4(skyBase.add(starSum), 1.0);
        })();

        return material;
    }

    /**
     * Builds and attaches the 3D nebula sky-dome and distant optical-flare hero stars to the scene.
     * @param {import('three').Scene} scene Target Three.js scene.
     * @returns {Group}
     */
    attach(scene) {
        this.dispose();

        const group = new Group();
        group.name = 'Weltraum-Hintergrund';
        group.userData.isEditorHelper = true;
        group.userData.excludeFromBounds = true;

        // 1. Seamless 3D GPU TSL procedural cosmic nebula + pinpoint stars sky-dome
        const skyGeo = new SphereGeometry(480, 48, 32);
        const skyMat = this.createNebulaSkyMaterial();
        const skyDome = new Mesh(skyGeo, skyMat);
        skyDome.name = 'Kosmos-Nebel-Kuppel';
        skyDome.raycast = () => {};
        skyDome.renderOrder = -100;
        skyDome.userData.isEditorHelper = true;
        group.add(skyDome);
        this.skyDome = skyDome;

        // 2. Distant hero stars with glowing white & colored bloom halos + delicate diffraction spikes
        const flareStarTex = this.createHeroStarTexture();
        const rand = this.createRng(7723);
        const heroPalette = [0xffffff, 0x99dcff, 0xffe2a8, 0xffae73, 0xd8bfff, 0x8ef2ff, 0xfff5e4];
        this.heroStars = [];
        for (let i = 0; i < 64; i++) {
            const theta = rand() * Math.PI * 2;
            const phi = Math.acos(2 * rand() - 1);
            const radius = 300 + rand() * 120;
            const color = heroPalette[i % heroPalette.length];
            const baseOpacity = 0.52 + rand() * 0.44;
            const spriteMat = new SpriteMaterial({
                map: flareStarTex,
                color,
                transparent: true,
                opacity: baseOpacity,
                depthWrite: false,
                fog: false,
                blending: AdditiveBlending
            });
            const sprite = new Sprite(spriteMat);
            sprite.position.set(
                Math.sin(phi) * Math.cos(theta) * radius,
                Math.cos(phi) * radius,
                Math.sin(phi) * Math.sin(theta) * radius
            );
            const baseScale = 4.2 + rand() * 9.5;
            sprite.scale.set(baseScale, baseScale, 1);
            sprite.raycast = () => {};
            sprite.userData.isEditorHelper = true;
            group.add(sprite);
            this.heroStars.push({sprite, baseOpacity, baseScale});
        }

        this.group = group;
        scene.add(group);
        this.syncVisuals();
        return group;
    }

    /**
     * Keeps the sky-dome and distant hero stars centered on the active camera so the
     * starfield stays infinitely far away regardless of camera translation.
     * @param {import('three').Camera | null | undefined} camera Active render camera.
     */
    followCamera(camera) {
        if (!this.group || !camera) {
            return;
        }
        this.group.position.copy(camera.position);
    }

    /**
     * Applies current star visibility, star glow intensity, and ambient nebula uniform to the live backdrop.
     */
    syncVisuals() {
        const showStars = Boolean(this.stars);
        const glow = Math.max(0.2, Math.min(2.5, Number(this.starGlow) || 1.15));
        if (this.uStarsEnabled) {
            this.uStarsEnabled.value = showStars ? 1.0 : 0.0;
        }
        if (this.uStarGlow) {
            this.uStarGlow.value = glow;
        }
        for (const entry of this.heroStars) {
            entry.sprite.visible = showStars;
            entry.sprite.material.opacity = Math.min(1, entry.baseOpacity * glow);
            const scale = entry.baseScale * (0.7 + glow * 0.3);
            entry.sprite.scale.set(scale, scale, 1);
        }
        const intensity = Math.max(0, Math.min(1.5, Number(this.nebulaOpacity) || 0));
        if (this.uNebulaIntensity) {
            this.uNebulaIntensity.value = intensity;
        }
    }

    /**
     * Captures serializable backdrop settings for environment JSON persistence.
     * @returns {{stars: boolean, nebulaOpacity: number, starGlow: number}}
     */
    snapshotState() {
        return {
            stars: Boolean(this.stars),
            nebulaOpacity: Number(this.nebulaOpacity),
            starGlow: Number(this.starGlow)
        };
    }

    /**
     * Validates an optional spaceBackdrop state object from imported JSON.
     * @param {unknown} state Candidate backdrop payload.
     * @returns {boolean}
     */
    isValidState(state) {
        if (state === undefined || state === null) {
            return true;
        }
        if (typeof state !== 'object' || Array.isArray(state)) {
            return false;
        }
        const validStarGlow = state.starGlow === undefined
            || (typeof state.starGlow === 'number' && Number.isFinite(state.starGlow) && state.starGlow >= 0.2 && state.starGlow <= 2.5);
        return typeof state.stars === 'boolean'
            && typeof state.nebulaOpacity === 'number'
            && Number.isFinite(state.nebulaOpacity)
            && state.nebulaOpacity >= 0
            && state.nebulaOpacity <= 1.5
            && validStarGlow;
    }

    /**
     * Restores saved backdrop settings onto the live starfield and nebula sky-dome.
     * @param {{stars?: boolean, nebulaOpacity?: number, starGlow?: number} | null | undefined} state Saved backdrop state.
     */
    restoreState(state) {
        this.stars = state?.stars ?? true;
        this.nebulaOpacity = Number.isFinite(state?.nebulaOpacity) ? state.nebulaOpacity : 0.0;
        this.starGlow = Number.isFinite(state?.starGlow) ? state.starGlow : 1.15;
        this.syncVisuals();
    }

    /**
     * Removes and disposes all sky-dome and hero-star GPU resources.
     */
    dispose() {
        if (this.group) {
            this.group.removeFromParent();
            this.skyDome?.geometry?.dispose();
            this.skyDome?.material?.dispose();
            for (const entry of this.heroStars) {
                entry.sprite.material?.dispose();
            }
            for (const texture of this.textures) {
                texture.dispose();
            }
        }
        this.group = null;
        this.skyDome = null;
        this.heroStars = [];
        this.textures = [];
        this.uNebulaIntensity = null;
        this.uStarsEnabled = null;
        this.uStarGlow = null;
    }

}
