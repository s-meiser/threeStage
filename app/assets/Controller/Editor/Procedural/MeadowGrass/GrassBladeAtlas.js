import {CanvasTexture, LinearFilter, LinearMipmapLinearFilter, MathUtils, NoColorSpace, SRGBColorSpace} from 'three';
import {Random} from '../../Templates/Waldweg/Terrain/Random.js';

/**
 * Generates paired procedural 512x512 Albedo and Normal Map atlases containing 16 distinct botanical
 * grass-blade strip variants (fresh meadow greens, olive tones, broad dark leaves, tall golden stalks,
 * and weathered dry straw blades) with longitudinal leaf veins, central midribs, and root shading.
 */
export class GrassBladeAtlas {
    static VARIANT_COUNT = 16;

    /**
     * Botanical color & rib profiles for all 16 blade columns (sRGB 0..255).
     * Mix of rich muted woodland/summer greens and warm late-summer golden/dry straw tones.
     */
    static PROFILES = [
        // 0-3: Classic meadow grass (muted natural greens, zero neon)
        {root: [32, 42, 18], mid: [72, 98, 39], tip: [122, 138, 56], dryTip: 0.14, veins: 7, spot: 0.08},
        {root: [38, 46, 20], mid: [86, 106, 44], tip: [142, 148, 66], dryTip: 0.22, veins: 8, spot: 0.10},
        {root: [28, 38, 17], mid: [62, 88, 36], tip: [108, 126, 52], dryTip: 0.10, veins: 6, spot: 0.06},
        {root: [42, 48, 22], mid: [94, 108, 48], tip: [152, 146, 72], dryTip: 0.28, veins: 7, spot: 0.12},
        // 4-6: Arching / drooping lush & late-summer blades
        {root: [34, 43, 19], mid: [78, 101, 41], tip: [138, 142, 62], dryTip: 0.25, veins: 8, spot: 0.11},
        {root: [44, 46, 22], mid: [102, 108, 49], tip: [164, 152, 76], dryTip: 0.36, veins: 7, spot: 0.14},
        {root: [36, 42, 20], mid: [84, 96, 42], tip: [146, 134, 68], dryTip: 0.32, veins: 9, spot: 0.16},
        // 7-9: Twisted / S-curved wild meadow blades
        {root: [30, 40, 18], mid: [68, 94, 38], tip: [126, 136, 58], dryTip: 0.18, veins: 7, spot: 0.09},
        {root: [40, 45, 21], mid: [92, 104, 46], tip: [156, 148, 72], dryTip: 0.30, veins: 8, spot: 0.15},
        {root: [35, 44, 19], mid: [76, 98, 43], tip: [134, 138, 64], dryTip: 0.20, veins: 6, spot: 0.10},
        // 10-11: Broad forest meadow / sedge leaves (deeper shaded woodland green)
        {root: [24, 34, 15], mid: [54, 80, 32], tip: [96, 114, 46], dryTip: 0.08, veins: 11, spot: 0.07},
        {root: [28, 38, 16], mid: [64, 88, 35], tip: [112, 124, 50], dryTip: 0.14, veins: 10, spot: 0.09},
        // 12-13: Tall slender reed / seed-bearing meadow stalks (golden upper tips)
        {root: [42, 46, 22], mid: [98, 108, 48], tip: [176, 158, 84], dryTip: 0.45, veins: 6, spot: 0.10},
        {root: [48, 48, 24], mid: [112, 114, 54], tip: [188, 166, 92], dryTip: 0.52, veins: 5, spot: 0.12},
        // 14-15: Dry / bent straw & weathered tan blades (crucial for photorealism!)
        {root: [48, 42, 22], mid: [134, 118, 62], tip: [186, 164, 96], dryTip: 0.72, veins: 8, spot: 0.22},
        {root: [44, 36, 20], mid: [118, 100, 52], tip: [168, 144, 82], dryTip: 0.80, veins: 7, spot: 0.26}
    ];

    constructor() {
        this.random = new Random();
    }

    /**
     * Synthesizes paired Albedo and Normal Map CanvasTextures covering all 16 blade strip variants.
     * @returns {{map: CanvasTexture, normalMap: CanvasTexture}}
     */
    createTextures() {
        const width = 512;
        const height = 512;
        const colWidth = width / GrassBladeAtlas.VARIANT_COUNT;

        const albedoCanvas = this.createCanvas(width, height);
        const normalCanvas = this.createCanvas(width, height);
        const albedoCtx = albedoCanvas.getContext('2d');
        const normalCtx = normalCanvas.getContext('2d');
        const albedoImg = albedoCtx.createImageData(width, height);
        const normalImg = normalCtx.createImageData(width, height);

        const nextRandom = this.random.createGenerator(8813);
        const {lerp, clamp, smoothstep} = MathUtils;

        for (let variant = 0; variant < GrassBladeAtlas.VARIANT_COUNT; variant++) {
            const profile = GrassBladeAtlas.PROFILES[variant];
            const xStart = variant * colWidth;
            // Per-variant subtle streak phase and dry-spot anchor positions
            const phaseA = nextRandom() * Math.PI * 2;
            const phaseB = nextRandom() * Math.PI * 2;
            const spotY1 = 0.28 + nextRandom() * 0.45;
            const spotY2 = 0.55 + nextRandom() * 0.35;
            const spotX1 = 0.22 + nextRandom() * 0.56;
            const spotX2 = 0.20 + nextRandom() * 0.60;

            for (let py = 0; py < height; py++) {
                // Canvas py=0 is top (v=1 in WebGL with flipY=true), py=height-1 is root (v=0)
                const v = 1 - py / (height - 1);
                const dryBlend = smoothstep(v, 1 - profile.dryTip, 1.0) * 0.65;
                const rootDark = smoothstep(v, 0.0, 0.22) * 0.48 + 0.52;

                // Vertical 3-stop base color interpolation
                const seg = v < 0.46 ? v / 0.46 : (v - 0.46) / 0.54;
                const c0 = v < 0.46 ? profile.root : profile.mid;
                const c1 = v < 0.46 ? profile.mid : profile.tip;
                const baseR = lerp(c0[0], c1[0], seg);
                const baseG = lerp(c0[1], c1[1], seg);
                const baseB = lerp(c0[2], c1[2], seg);

                // Subtle longitudinal organic waviness along the blade
                const grainY = Math.sin(v * 29 + phaseA) * 0.5 + Math.cos(v * 63 + phaseB) * 0.5;

                for (let lx = 0; lx < colWidth; lx++) {
                    const u = lx / (colWidth - 1);
                    const centerDist = Math.abs(u - 0.5) * 2; // 0 at center midrib, 1 at edges

                    // Botanical parallel leaf veins + distinct central midrib groove
                    const ribPhase = u * Math.PI * 2 * profile.veins;
                    const ribHeight = Math.sin(ribPhase) * 0.5 + 0.5;
                    const ribDeriv = Math.cos(ribPhase) * 0.34;
                    const midribGroove = Math.exp(-(((u - 0.5) * 9.5) ** 2));
                    const midribSlope = (u - 0.5) * 16 * midribGroove;

                    // Subtle cross-cell roughness and weathering spots
                    const d1 = Math.hypot((u - spotX1) * 1.4, (v - spotY1) * 3.8);
                    const d2 = Math.hypot((u - spotX2) * 1.5, (v - spotY2) * 4.2);
                    const spotMask = clamp(
                        (Math.exp(-d1 * d1 * 18) + Math.exp(-d2 * d2 * 22)) * profile.spot * 2.4,
                        0,
                        0.75
                    );

                    const microNoise = (nextRandom() - 0.5) * 7;
                    const veinShade = lerp(0.88, 1.09, ribHeight) * (1 - midribGroove * 0.14);
                    const edgeHighlight = lerp(0.95, 1.07, centerDist * centerDist);
                    const shade = veinShade * edgeHighlight * rootDark;

                    // Blend toward dry warm straw on tips and weathering spots
                    let r = lerp(baseR * shade, 178 * rootDark, dryBlend);
                    let g = lerp(baseG * shade, 154 * rootDark, dryBlend);
                    let b = lerp(baseB * shade, 86 * rootDark, dryBlend);

                    r = lerp(r, 92, spotMask) + grainY * 4 + microNoise;
                    g = lerp(g, 74, spotMask) + grainY * 4 + microNoise;
                    b = lerp(b, 40, spotMask) + grainY * 2.5 + microNoise * 0.7;

                    // Tangent-space normal for parallel veins + cupped V-midrib
                    const cupSlope = (u - 0.5) * 0.65;
                    const nx = clamp(-(ribDeriv + midribSlope * 0.45 + cupSlope), -0.85, 0.85);
                    const ny = clamp(grainY * 0.08, -0.3, 0.3);
                    const nz = Math.sqrt(Math.max(0.05, 1 - nx * nx - ny * ny));

                    const px = xStart + lx;
                    const idx = (py * width + px) * 4;

                    albedoImg.data[idx] = clamp(Math.round(r), 0, 255);
                    albedoImg.data[idx + 1] = clamp(Math.round(g), 0, 255);
                    albedoImg.data[idx + 2] = clamp(Math.round(b), 0, 255);
                    albedoImg.data[idx + 3] = 255;

                    normalImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
                    normalImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
                    normalImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
                    normalImg.data[idx + 3] = 255;
                }
            }
        }

        albedoCtx.putImageData(albedoImg, 0, 0);
        normalCtx.putImageData(normalImg, 0, 0);

        const map = new CanvasTexture(albedoCanvas);
        map.colorSpace = SRGBColorSpace;
        map.minFilter = LinearMipmapLinearFilter;
        map.magFilter = LinearFilter;
        map.anisotropy = 4;
        map.needsUpdate = true;

        const normalMap = new CanvasTexture(normalCanvas);
        normalMap.colorSpace = NoColorSpace;
        normalMap.minFilter = LinearMipmapLinearFilter;
        normalMap.magFilter = LinearFilter;
        normalMap.anisotropy = 4;
        normalMap.needsUpdate = true;

        return {map, normalMap};
    }

    /**
     * Creates a 2D canvas element in browser environments (or returns a minimal headless canvas shim).
     * @param {number} width Pixel width.
     * @param {number} height Pixel height.
     * @returns {HTMLCanvasElement}
     */
    createCanvas(width, height) {
        if (typeof document !== 'undefined') {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            return canvas;
        }
        return {
            width,
            height,
            getContext() {
                return {
                    createImageData: (w, h) => ({width: w, height: h, data: new Uint8ClampedArray(w * h * 4)}),
                    putImageData() {}
                };
            }
        };
    }

}
