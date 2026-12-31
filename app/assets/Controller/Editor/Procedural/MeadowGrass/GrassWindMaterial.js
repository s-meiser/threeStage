import {DoubleSide, Vector2, Vector3} from 'three';
import {MeshStandardNodeMaterial} from 'three/webgpu';
import {
    abs,
    attribute,
    cameraPosition,
    clamp,
    distance,
    dot,
    float,
    Fn,
    If,
    length,
    materialColor,
    materialEmissive,
    max,
    mix,
    modelWorldMatrix,
    modelWorldMatrixInverse,
    normalize,
    positionLocal,
    positionWorld,
    pow,
    select,
    sin,
    smoothstep,
    uniform,
    vec2,
    vec3,
    vec4
} from 'three/tsl';
import {WindSystem} from '../../World/WindSystem.js';
import {GrassBladeAtlas} from './GrassBladeAtlas.js';

/**
 * Shared TSL PBR grass wind material builder used by both MeadowGrass and HighQualityGrass,
 * providing GPU wind sway, gust sheen, root ambient occlusion, and backlit translucency.
 */
export class GrassWindMaterial {

    constructor() {
        this.atlasGenerator = new GrassBladeAtlas();
    }

    /**
     * Creates a botanical PBR MeshStandardNodeMaterial driven by TSL wind, root AO, and backlit translucency.
     * @param {import('../../World/WindSystem.js').WindSystem | null} windSystem Scene wind controller.
     * @param {number} [initialObjectFactor=1] Initial per-object wind multiplier.
     * @returns {MeshStandardNodeMaterial}
     */
    createMaterial(windSystem, initialObjectFactor = 1) {
        const {map, normalMap} = this.atlasGenerator.createTextures();
        const material = new MeshStandardNodeMaterial({
            name: 'Prozedurales Wiesengras',
            map,
            normalMap,
            normalScale: new Vector2(0.85, 0.85),
            color: 0xffffff,
            roughness: 0.80,
            metalness: 0.0,
            side: DoubleSide
        });

        const shared = windSystem?.uniforms;
        const uWindTime = shared?.uWindTime ?? uniform(0);
        const uWindStrength = shared?.uWindStrength ?? uniform(0);
        const uWindSpeed = shared?.uWindSpeed ?? uniform(1.45);
        const uWindDir = shared?.uWindDir ?? uniform(new Vector2(0.9, 0.42));
        const uWindTurbulence = shared?.uWindTurbulence ?? uniform(0.55);
        const uWindOrigin = shared?.uWindOrigin ?? uniform(new Vector3(0, 0, 0));
        const uWindRadius = shared?.uWindRadius ?? uniform(0);
        const uWindSunDir = shared?.uWindSunDir ?? uniform(new Vector3(0.55, 0.65, 0.52).normalize());

        const evaluateGust = Fn(([worldPosXZ]) => {
            const primaryPhase = dot(worldPosXZ, uWindDir).mul(0.34).sub(uWindTime.mul(uWindSpeed));
            const crossDir = vec2(uWindDir.y.negate(), uWindDir.x);
            return sin(primaryPhase).mul(0.55)
                .add(sin(primaryPhase.mul(0.47).add(dot(worldPosXZ, crossDir).mul(0.21))).mul(0.45));
        });

        const bindShader = (targetMaterial, windFactor, owner = null) => {
            const aGrassWind = attribute('aGrassWind', 'vec4');
            const vGrassHeight = aGrassWind.x.toVarying('vGrassHeight');
            const vGrassTint = aGrassWind.w.toVarying('vGrassTint');

            targetMaterial.positionNode = Fn(() => {
                const pos = positionLocal.toVar();
                const hFrac = aGrassWind.x;
                const bladeH = aGrassWind.y;
                const bladeFlex = aGrassWind.z;
                const activeWind = uWindStrength.mul(windFactor);

                If(activeWind.greaterThan(0.0001), () => {
                    const worldPos = modelWorldMatrix.mul(vec4(pos, 1.0)).xyz;
                    const distToOrigin = distance(worldPos, uWindOrigin);
                    const safeRadius = max(uWindRadius, 0.001);
                    const falloff = float(1.0).sub(smoothstep(safeRadius.mul(0.15), safeRadius, distToOrigin));
                    const zoneMask = select(uWindRadius.greaterThan(0.001), falloff, float(1.0));

                    const gustWave = evaluateGust(worldPos.xz);
                    const flutter = sin(
                        uWindTime.mul(3.9).add(worldPos.x.mul(4.3)).add(worldPos.z.mul(3.7))
                    ).mul(0.16).mul(uWindTurbulence);
                    const sway = float(0.35)
                        .add(gustWave.mul(float(0.45).add(uWindTurbulence.mul(0.35))))
                        .add(flutter)
                        .mul(activeWind)
                        .mul(bladeFlex)
                        .mul(zoneMask);

                    const bend = hFrac.mul(hFrac).mul(bladeH).mul(sway);
                    const worldDir = vec3(uWindDir.x, 0.0, uWindDir.y);
                    const localDirRaw = modelWorldMatrixInverse.mul(vec4(worldDir, 0.0)).xyz;
                    const localDirLen = length(localDirRaw);

                    If(localDirLen.greaterThan(0.0001), () => {
                        const localDir = localDirRaw.div(localDirLen);
                        pos.addAssign(localDir.mul(bend));
                        pos.y.subAssign(abs(bend).mul(0.24));
                    });
                });

                return pos;
            })();

            const vGrassGust = Fn(() => {
                const activeWind = uWindStrength.mul(windFactor);
                const worldPos = modelWorldMatrix.mul(vec4(positionLocal, 1.0)).xyz;
                const gust = select(activeWind.greaterThan(0.0001), evaluateGust(worldPos.xz), float(0.0));
                return clamp(gust.mul(0.5).add(0.5), 0.0, 1.0);
            })().toVarying('vGrassGust');

            targetMaterial.colorNode = Fn(() => {
                const macroTint = mix(vec3(0.84, 0.90, 0.80), vec3(1.12, 1.04, 0.88), vGrassTint);
                const rootAo = smoothstep(0.0, 0.30, vGrassHeight).mul(0.64).add(0.36);
                const waveSheen = mix(0.95, 1.07, vGrassGust.mul(vGrassHeight));
                return vec4(materialColor.rgb.mul(macroTint).mul(rootAo).mul(waveSheen), materialColor.a);
            })();

            targetMaterial.emissiveNode = Fn(() => {
                const viewToCam = normalize(cameraPosition.sub(positionWorld));
                const backLight = pow(clamp(dot(viewToCam, normalize(uWindSunDir).negate()), 0.0, 1.0), 3.5);
                const sssTint = mix(vec3(0.11, 0.17, 0.03), vec3(0.26, 0.21, 0.06), vGrassTint);
                const tipMask = vGrassHeight.mul(vGrassHeight);
                return materialEmissive.add(sssTint.mul(float(0.03).add(backLight.mul(0.32))).mul(tipMask));
            })();

            WindSystem.registerMaterialBinding(targetMaterial, {
                kind: 'meadowGrass',
                strengthUniform: windFactor,
                rebind: bindShader,
                owner
            });
            targetMaterial.needsUpdate = true;
        };

        const factorUniform = uniform(initialObjectFactor);
        bindShader(material, factorUniform);
        return material;
    }

}
