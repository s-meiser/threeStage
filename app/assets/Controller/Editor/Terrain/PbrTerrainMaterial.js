import {Color, NoColorSpace, RepeatWrapping, SRGBColorSpace, Vector3} from 'three';
import {MeshStandardNodeMaterial} from 'three/webgpu';
import {
    clamp,
    cos,
    dFdx,
    dFdy,
    dot,
    float,
    floor,
    Fn,
    fract,
    If,
    materialReference,
    max,
    mix,
    normalMap,
    normalize,
    select,
    sin,
    smoothstep,
    struct,
    texture,
    uniform,
    uv,
    vec2,
    vec3,
    vec4
} from 'three/tsl';

/**
 * Builds a WebGPU/WebGL2-compatible Three Shading Language (TSL) multi-layer PBR terrain material
 * featuring 3-tap stochastic hex-tiling (random per-cell UV offset and rotation with explicit
 * screen-space gradients and tangent-space normal counter-rotation), height-based splat blending,
 * procedural shader macro variation, live TSL tuning uniforms, and full Albedo, Normal, Roughness,
 * and Cavity AO channels.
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

        const detailAnisotropy = Math.min(anisotropy, 4);
        layer.diff.anisotropy = anisotropy;
        layer.nor.anisotropy = detailAnisotropy;
        layer.rdh.anisotropy = detailAnisotropy;

        for (const tex of [layer.diff, layer.nor, layer.rdh]) {
            tex.wrapS = RepeatWrapping;
            tex.wrapT = RepeatWrapping;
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
     * @param {boolean} [options.transparentBase=false] When true, unpainted regions (`paintCoverage == 0`) render fully transparent instead of `baseColor`.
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
        transparentBase = false,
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
            metalness: 0.0,
            transparent: Boolean(transparentBase),
            alphaTest: transparentBase ? 0.01 : 0.0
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

        const hash3 = Fn(([cell]) => {
            const p3 = fract(vec3(cell.x, cell.y, cell.x).mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
            p3.addAssign(dot(p3, vec3(p3.y, p3.z, p3.x).add(33.33)));
            return fract(vec3(
                p3.x.add(p3.y).mul(p3.z),
                p3.x.add(p3.z).mul(p3.y),
                p3.y.add(p3.z).mul(p3.x)
            ));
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
        // Compute continuous derivatives in uniform control flow before dynamic per-layer branching.
        const ddxUv = dFdx(baseUv);
        const ddyUv = dFdy(baseUv);
        const splat = texture(splatMap, uv());

        const LayerSample = struct({
            albedo: 'vec3',
            normal: 'vec3',
            rdh: 'vec3'
        });

        const pow6 = (x) => {
            const x2 = x.mul(x);
            return x2.mul(x2).mul(x2);
        };

        const sampleLayer = (layer, scaleUniform, tintUniform, seedOffset, splatWeight) => {
            const evalLayer = Fn(() => {
                const result = LayerSample({
                    albedo: vec3(0.0, 0.0, 0.0),
                    normal: vec3(0.0, 0.0, 1.0),
                    rdh: vec3(0.88, 0.0, 1.0)
                }).toVar();

                // Skip all 9 texture fetches for layers with zero splat coverage at this fragment.
                If(splatWeight.greaterThan(0.002), () => {
                    const layerScale = max(scaleUniform, 0.05);
                    const layerUv = baseUv.mul(layerScale);
                    const ddxBase = ddxUv.mul(layerScale);
                    const ddyBase = ddyUv.mul(layerScale);

                    // Equilateral triangle grid (stochastic hex-tiling) breaks up periodic bands and checkerboards.
                    const gridFreq = max(uniforms.uAntiTilingScale, 0.05).mul(3.2);
                    const skewUv = vec2(
                        layerUv.x.sub(layerUv.y.mul(0.57735027)),
                        layerUv.y.mul(1.15470054)
                    ).mul(gridFreq);
                    const gridCell = floor(skewUv);
                    const gridFract = fract(skewUv);
                    const isUpper = gridFract.x.add(gridFract.y).greaterThan(1.0);

                    const v1 = select(isUpper, gridCell.add(vec2(1.0, 1.0)), gridCell);
                    const v2 = gridCell.add(vec2(1.0, 0.0));
                    const v3 = gridCell.add(vec2(0.0, 1.0));

                    const w1 = select(isUpper, gridFract.x.add(gridFract.y).sub(1.0), float(1.0).sub(gridFract.x).sub(gridFract.y));
                    const w2 = select(isUpper, float(1.0).sub(gridFract.y), gridFract.x);
                    const w3 = select(isUpper, float(1.0).sub(gridFract.x), gridFract.y);

                    const layerSeed = vec2(...seedOffset);
                    const sampleCell = (vertex, baryWeight) => {
                        const diff = vec3(0.0, 0.0, 0.0).toVar();
                        const rdh = vec3(0.88, 0.0, 1.0).toVar();
                        const normal = vec3(0.0, 0.0, 1.0).toVar();

                        // Skip negligible hex taps (w <= 0.06 contributes < 0.1% after pow6 sharpening).
                        If(baryWeight.greaterThan(0.06), () => {
                            const rnd = hash3(vertex.add(layerSeed));
                            const angle = rnd.z.mul(6.2831853);
                            const ca = cos(angle);
                            const sa = sin(angle);

                            const cellUv = vec2(
                                layerUv.x.mul(ca).sub(layerUv.y.mul(sa)),
                                layerUv.x.mul(sa).add(layerUv.y.mul(ca))
                            ).add(vec2(rnd.x, rnd.y));
                            const gradX = vec2(
                                ddxBase.x.mul(ca).sub(ddxBase.y.mul(sa)),
                                ddxBase.x.mul(sa).add(ddxBase.y.mul(ca))
                            );
                            const gradY = vec2(
                                ddyBase.x.mul(ca).sub(ddyBase.y.mul(sa)),
                                ddyBase.x.mul(sa).add(ddyBase.y.mul(ca))
                            );

                            diff.assign(texture(layer.diff, cellUv).grad(gradX, gradY).rgb);
                            rdh.assign(texture(layer.rdh, cellUv).grad(gradX, gradY).rgb);
                            const nRaw = texture(layer.nor, cellUv).grad(gradX, gradY).rgb.mul(2.0).sub(1.0);
                            // Counter-rotate tangent-space XY normal back into the unrotated UV frame via R(angle)^T.
                            normal.assign(vec3(
                                nRaw.x.mul(ca).add(nRaw.y.mul(sa)),
                                nRaw.x.mul(sa.negate()).add(nRaw.y.mul(ca)),
                                nRaw.z
                            ));
                        });

                        return {diff, rdh, normal};
                    };

                    const s1 = sampleCell(v1, w1);
                    const s2 = sampleCell(v2, w2);
                    const s3 = sampleCell(v3, w3);

                    // Height-aware sharpened weights eliminate cell ghosting while preserving seam-free transitions.
                    const a1 = select(w1.greaterThan(0.06), w1.mul(s1.rdh.y.mul(0.6).add(0.4)), float(0.0));
                    const a2 = select(w2.greaterThan(0.06), w2.mul(s2.rdh.y.mul(0.6).add(0.4)), float(0.0));
                    const a3 = select(w3.greaterThan(0.06), w3.mul(s3.rdh.y.mul(0.6).add(0.4)), float(0.0));
                    const aMax = max(max(a1, a2), max(a3, 0.0001));
                    const bw1 = pow6(a1.div(aMax));
                    const bw2 = pow6(a2.div(aMax));
                    const bw3 = pow6(a3.div(aMax));
                    const bwSum = bw1.add(bw2).add(bw3);
                    const fw1 = bw1.div(bwSum);
                    const fw2 = bw2.div(bwSum);
                    const fw3 = bw3.div(bwSum);

                    result.get('albedo').assign(
                        s1.diff.mul(fw1)
                            .add(s2.diff.mul(fw2))
                            .add(s3.diff.mul(fw3))
                            .mul(tintUniform)
                    );
                    result.get('rdh').assign(
                        s1.rdh.mul(fw1)
                            .add(s2.rdh.mul(fw2))
                            .add(s3.rdh.mul(fw3))
                    );
                    result.get('normal').assign(normalize(
                        s1.normal.mul(fw1)
                            .add(s2.normal.mul(fw2))
                            .add(s3.normal.mul(fw3))
                    ));
                });

                return result;
            });

            const sample = evalLayer().toVar();
            const rdh = sample.get('rdh');
            return {
                albedo: sample.get('albedo'),
                normal: sample.get('normal'),
                roughness: rdh.x,
                height: rdh.y,
                ao: rdh.z
            };
        };

        const trailSample = sampleLayer(layers.trail, uniforms.uTrailTileScale, uniforms.uTrailTint, [3.1, 7.4], splat.x);
        const groundSample = sampleLayer(layers.ground, uniforms.uGroundTileScale, uniforms.uGroundTint, [11.7, 2.3], splat.y);
        const leavesSample = sampleLayer(layers.leaves, uniforms.uLeavesTileScale, uniforms.uLeavesTint, [5.9, 14.2], splat.z);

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

        // Two-octave shader macro noise keeps large painted areas natural even on blank splat canvases.
        const macroN1 = valueNoise(baseUv.mul(0.085).add(vec2(13.7, 4.2)));
        const macroN2 = valueNoise(baseUv.mul(0.23).add(vec2(29.1, 17.8)));
        const proceduralMacro = macroN1.mul(0.65).add(macroN2.mul(0.35));
        const macroField = clamp(splat.w.sub(0.5).mul(0.65).add(proceduralMacro), 0.0, 1.0);
        const rawMacro = mix(vec3(0.84, 0.89, 0.80), vec3(1.08, 1.05, 0.96), macroField);
        const macroTint = mix(vec3(1.0, 1.0, 1.0), rawMacro, clamp(uniforms.uMacroStrength, 0.0, 1.5));
        const paintCoverage = clamp(splat.x.add(splat.y).add(splat.z), 0.0, 1.0);

        const paintedAlbedo = trailSample.albedo.mul(wTrail)
            .add(groundSample.albedo.mul(wGround))
            .add(leavesSample.albedo.mul(wLeaves))
            .mul(macroTint);
        // On transparent canvases keep pure painted albedo so feathered brush edges never develop a gray halo.
        const blendedAlbedo = (transparentBase
            ? paintedAlbedo
            : mix(uniforms.uBaseColor, paintedAlbedo, paintCoverage)
        ).mul(materialReference('color', 'color'));

        const paintedNormal = trailSample.normal.mul(wTrail)
            .add(groundSample.normal.mul(wGround))
            .add(leavesSample.normal.mul(wLeaves));
        const blendedNormal = normalize(
            (transparentBase
                ? paintedNormal
                : mix(vec3(0.0, 0.0, 1.0), paintedNormal, paintCoverage)
            ).add(vec3(0.0, 0.0, 0.0001))
        );
        const packedNormal = blendedNormal.mul(0.5).add(0.5);

        const paintedRoughness = trailSample.roughness.mul(wTrail)
            .add(groundSample.roughness.mul(wGround))
            .add(leavesSample.roughness.mul(wLeaves));
        const blendedRoughness = clamp(
            (transparentBase
                ? paintedRoughness
                : mix(float(0.88), paintedRoughness, paintCoverage)
            ).mul(materialReference('roughness', 'float')),
            0.08,
            1.0
        );

        const paintedAo = trailSample.ao.mul(wTrail)
            .add(groundSample.ao.mul(wGround))
            .add(leavesSample.ao.mul(wLeaves));
        const blendedAo = clamp(
            transparentBase ? paintedAo : mix(float(1.0), paintedAo, paintCoverage),
            0.35,
            1.0
        );

        material.colorNode = vec4(blendedAlbedo, 1.0);
        if (transparentBase) {
            material.opacityNode = paintCoverage.mul(materialReference('opacity', 'float'));
        }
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
