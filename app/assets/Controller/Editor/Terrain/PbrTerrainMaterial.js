import {Color, NoColorSpace, RepeatWrapping, SRGBColorSpace, Vector3} from 'three';
import {MeshStandardNodeMaterial} from 'three/webgpu';
import {
    clamp,
    dot,
    float,
    floor,
    Fn,
    fract,
    materialReference,
    max,
    mix,
    normalMap,
    normalize,
    smoothstep,
    texture,
    uniform,
    uv,
    vec2,
    vec3,
    vec4
} from 'three/tsl';

/**
 * Builds a WebGPU/WebGL2-compatible Three Shading Language (TSL) multi-layer PBR terrain material
 * featuring 2-tap rotated anti-tiling (with tangent-space normal counter-rotation), height-based
 * splat blending, live TSL tuning uniforms, and full Albedo, Normal, Roughness, and Cavity AO channels.
 */
export class PbrTerrainMaterial {
    static DEFAULT_SHADER = {
        heightInfluence: 0.42,
        blendContrast: 0.22,
        antiTilingScale: 0.37,
        normalStrength: 1.0,
        macroStrength: 1.0
    };

    /**
     * Maps created PBR terrain materials to their live TSL uniforms without polluting userData.
     * @type {WeakMap<MeshStandardNodeMaterial, Record<string, import('three/tsl').UniformNode>>}
     */
    static uniformsMap = new WeakMap();

    /**
     * Returns the live TSL uniform map for a PBR terrain material, if present.
     * @param {import('three').Material | null | undefined} material Candidate terrain material.
     * @returns {Record<string, import('three/tsl').UniformNode> | undefined}
     */
    static getUniforms(material) {
        return material ? PbrTerrainMaterial.uniformsMap.get(material) : undefined;
    }

    /**
     * Configures wrapping, anisotropy, and color spaces on one PBR layer's textures.
     * @param {{diff: import('three').Texture, nor: import('three').Texture, rdh: import('three').Texture}} layer Texture triplet.
     * @param {number} [anisotropy=8] Anisotropic filtering level for sharp grazing terrain angles.
     */
    prepareLayerTextures(layer, anisotropy = 8) {
        layer.diff.colorSpace = SRGBColorSpace;
        layer.nor.colorSpace = NoColorSpace;
        layer.rdh.colorSpace = NoColorSpace;

        for (const tex of [layer.diff, layer.nor, layer.rdh]) {
            tex.wrapS = RepeatWrapping;
            tex.wrapT = RepeatWrapping;
            tex.anisotropy = anisotropy;
            tex.needsUpdate = true;
        }
    }

    /**
     * Creates a 3-layer height-blended PBR terrain MeshStandardNodeMaterial with live TSL uniforms.
     * Keeps `map` (overview fallback) and `bumpMap` (tile repeat reference) populated so
     * SceneState serialization, TerrainExport, and live Inspector UV/roughness/normalScale controls keep working.
     * @param {object} options Material inputs.
     * @param {import('three').Texture} options.splatMap RGBA splat mask (R=trail, G=ground, B=leaves, A=macro variation).
     * @param {import('three').Texture} options.overviewMap Baked sRGB fallback color map (used by GLB terrain export).
     * @param {{
     *   ground: {diff: import('three').Texture, nor: import('three').Texture, rdh: import('three').Texture, tileScale?: number, tint?: [number, number, number]},
     *   trail: {diff: import('three').Texture, nor: import('three').Texture, rdh: import('three').Texture, tileScale?: number, tint?: [number, number, number]},
     *   leaves: {diff: import('three').Texture, nor: import('three').Texture, rdh: import('three').Texture, tileScale?: number, tint?: [number, number, number]}
     * }} options.layers Three tiled PBR material layers.
     * @param {import('three').Texture} options.repeatReference Texture whose repeat/offset controls global PBR tile density.
     * @param {Partial<typeof PbrTerrainMaterial.DEFAULT_SHADER>} [options.shader] Initial TSL shader tuning values.
     * @param {string | number | [number, number, number]} [options.baseColor='#6a6d72'] Neutral unpainted surface color shown where splat RGB sum is below 1.
     * @param {string} [options.name='PBR Waldboden'] Material display name.
     * @returns {MeshStandardNodeMaterial}
     */
    createMaterial({
        splatMap,
        overviewMap,
        layers,
        repeatReference,
        shader = {},
        baseColor = '#6a6d72',
        name = 'PBR Waldboden'
    }) {
        splatMap.colorSpace = NoColorSpace;
        splatMap.needsUpdate = true;

        this.prepareLayerTextures(layers.ground);
        this.prepareLayerTextures(layers.trail);
        this.prepareLayerTextures(layers.leaves);

        const shaderValues = {...PbrTerrainMaterial.DEFAULT_SHADER, ...shader};
        const material = new MeshStandardNodeMaterial({
            name,
            map: overviewMap,
            bumpMap: repeatReference,
            roughness: 1.0,
            metalness: 0.0
        });

        const baseRepeat = uniform(repeatReference.repeat);
        const baseOffset = uniform(repeatReference.offset);
        const neutralColor = Array.isArray(baseColor)
            ? new Vector3(...baseColor)
            : (() => {
                const c = new Color(baseColor);
                return new Vector3(c.r, c.g, c.b);
            })();
        const uniforms = {
            uBaseColor: uniform(neutralColor),
            uGroundTileScale: uniform(layers.ground.tileScale ?? 1.0),
            uTrailTileScale: uniform(layers.trail.tileScale ?? 1.15),
            uLeavesTileScale: uniform(layers.leaves.tileScale ?? 1.35),
            uGroundTint: uniform(new Vector3(...(layers.ground.tint ?? [1, 1, 1]))),
            uTrailTint: uniform(new Vector3(...(layers.trail.tint ?? [1, 1, 1]))),
            uLeavesTint: uniform(new Vector3(...(layers.leaves.tint ?? [1, 1, 1]))),
            uHeightInfluence: uniform(shaderValues.heightInfluence),
            uBlendContrast: uniform(shaderValues.blendContrast),
            uAntiTilingScale: uniform(shaderValues.antiTilingScale),
            uNormalStrength: uniform(shaderValues.normalStrength),
            uMacroStrength: uniform(shaderValues.macroStrength)
        };

        const hash2 = Fn(([cell]) => {
            const p = fract(vec3(cell.x, cell.y, cell.x).mul(0.1031)).toVar();
            p.addAssign(dot(p, vec3(p.y, p.z, p.x).add(33.33)));
            return fract(p.x.add(p.y).mul(p.z));
        });

        const valueNoise = Fn(([coord]) => {
            const cell = floor(coord);
            const fRaw = fract(coord);
            const f = fRaw.mul(fRaw).mul(float(3.0).sub(fRaw.mul(2.0)));
            return mix(
                mix(hash2(cell), hash2(cell.add(vec2(1.0, 0.0))), f.x),
                mix(hash2(cell.add(vec2(0.0, 1.0))), hash2(cell.add(vec2(1.0, 1.0))), f.x),
                f.y
            );
        });

        const baseUv = uv().mul(baseRepeat).add(baseOffset);

        const sampleLayer = (layer, scaleUniform, tintUniform, noiseOffset) => {
            const layerUv = baseUv.mul(max(scaleUniform, 0.05));
            // 36.87 deg rotation (cos = 0.8, sin = 0.6) breaks up repeating grid patterns at distance.
            const turnedUv = vec2(
                layerUv.x.mul(0.80).sub(layerUv.y.mul(0.60)),
                layerUv.x.mul(0.60).add(layerUv.y.mul(0.80))
            ).mul(0.83).add(vec2(0.37, 0.19));

            const tileBlend = smoothstep(
                0.22,
                0.78,
                valueNoise(layerUv.mul(max(uniforms.uAntiTilingScale, 0.01)).add(vec2(...noiseOffset)))
            );

            const albedo = mix(
                texture(layer.diff, layerUv).rgb,
                texture(layer.diff, turnedUv).rgb,
                tileBlend
            ).mul(tintUniform);

            const rdh = mix(
                texture(layer.rdh, layerUv).rgb,
                texture(layer.rdh, turnedUv).rgb,
                tileBlend
            );

            const nA = texture(layer.nor, layerUv).rgb.mul(2.0).sub(1.0);
            const nBRaw = texture(layer.nor, turnedUv).rgb.mul(2.0).sub(1.0);
            // Counter-rotate tangent-space XY normal back into the unrotated UV frame via Jacobian transpose.
            const nB = vec3(
                nBRaw.x.mul(0.80).add(nBRaw.y.mul(0.60)),
                nBRaw.x.mul(-0.60).add(nBRaw.y.mul(0.80)),
                nBRaw.z
            );
            const normal = normalize(mix(nA, nB, tileBlend));

            return {
                albedo,
                normal,
                roughness: rdh.x,
                height: rdh.y,
                ao: rdh.z
            };
        };

        const trailSample = sampleLayer(layers.trail, uniforms.uTrailTileScale, uniforms.uTrailTint, [3.1, 7.4]);
        const groundSample = sampleLayer(layers.ground, uniforms.uGroundTileScale, uniforms.uGroundTint, [11.7, 2.3]);
        const leavesSample = sampleLayer(layers.leaves, uniforms.uLeavesTileScale, uniforms.uLeavesTint, [5.9, 14.2]);

        const splat = texture(splatMap, uv());
        const bTrail = splat.x.add(trailSample.height.mul(uniforms.uHeightInfluence).mul(smoothstep(0.0, 0.25, splat.x)));
        const bGround = splat.y.add(groundSample.height.mul(uniforms.uHeightInfluence).mul(smoothstep(0.0, 0.25, splat.y)));
        const bLeaves = splat.z.add(leavesSample.height.mul(uniforms.uHeightInfluence).mul(smoothstep(0.0, 0.25, splat.z)));

        const heightCutoff = max(max(bTrail, bGround), bLeaves).sub(max(uniforms.uBlendContrast, 0.02));
        const rawTrail = max(bTrail.sub(heightCutoff), 0.0);
        const rawGround = max(bGround.sub(heightCutoff), 0.0);
        const rawLeaves = max(bLeaves.sub(heightCutoff), 0.0);
        const weightSum = max(rawTrail.add(rawGround).add(rawLeaves), 0.0001);

        const wTrail = rawTrail.div(weightSum);
        const wGround = rawGround.div(weightSum);
        const wLeaves = rawLeaves.div(weightSum);

        const rawMacro = mix(vec3(0.84, 0.89, 0.80), vec3(1.08, 1.05, 0.96), splat.w);
        const macroTint = mix(vec3(1.0, 1.0, 1.0), rawMacro, clamp(uniforms.uMacroStrength, 0.0, 1.5));
        const paintCoverage = clamp(splat.x.add(splat.y).add(splat.z), 0.0, 1.0);

        const paintedAlbedo = trailSample.albedo.mul(wTrail)
            .add(groundSample.albedo.mul(wGround))
            .add(leavesSample.albedo.mul(wLeaves))
            .mul(macroTint);
        const blendedAlbedo = mix(uniforms.uBaseColor, paintedAlbedo, paintCoverage)
            .mul(materialReference('color', 'color'));

        const paintedNormal = trailSample.normal.mul(wTrail)
            .add(groundSample.normal.mul(wGround))
            .add(leavesSample.normal.mul(wLeaves));
        const blendedNormal = normalize(
            mix(vec3(0.0, 0.0, 1.0), paintedNormal, paintCoverage).add(vec3(0.0, 0.0, 0.0001))
        );
        const packedNormal = blendedNormal.mul(0.5).add(0.5);

        const paintedRoughness = trailSample.roughness.mul(wTrail)
            .add(groundSample.roughness.mul(wGround))
            .add(leavesSample.roughness.mul(wLeaves));
        const blendedRoughness = clamp(
            mix(float(0.88), paintedRoughness, paintCoverage)
                .mul(materialReference('roughness', 'float')),
            0.08,
            1.0
        );

        const paintedAo = trailSample.ao.mul(wTrail)
            .add(groundSample.ao.mul(wGround))
            .add(leavesSample.ao.mul(wLeaves));
        const blendedAo = clamp(
            mix(float(1.0), paintedAo, paintCoverage),
            0.35,
            1.0
        );

        material.colorNode = vec4(blendedAlbedo, 1.0);
        material.normalNode = normalMap(
            packedNormal,
            materialReference('normalScale', 'vec2').mul(max(uniforms.uNormalStrength, 0.0))
        );
        material.roughnessNode = blendedRoughness;
        material.aoNode = mix(float(1.0), blendedAo, materialReference('aoMapIntensity', 'float'));
        material.needsUpdate = true;

        PbrTerrainMaterial.uniformsMap.set(material, uniforms);

        const managedTextures = [
            splatMap,
            layers.ground.diff, layers.ground.nor, layers.ground.rdh,
            layers.trail.diff, layers.trail.nor, layers.trail.rdh,
            layers.leaves.diff, layers.leaves.nor, layers.leaves.rdh
        ];
        material.addEventListener('dispose', () => {
            for (const tex of managedTextures) {
                tex.dispose();
            }
        });

        return material;
    }

}
