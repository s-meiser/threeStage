import {ACESFilmicToneMapping, PCFShadowMap, SRGBColorSpace} from 'three';
import {WebGPURenderer} from 'three/webgpu';

const SOFTWARE_ADAPTER_PATTERN = /swiftshader|llvmpipe|lavapipe|softpipe|microsoft basic render|\bcpu\b/i;

export class Renderer {

    /**
     * Checks whether the browser exposes a hardware-accelerated WebGPU adapter rather than a
     * CPU software fallback (such as SwiftShader or Lavapipe on Linux).
     * @returns {Promise<boolean>}
     */
    async hasHardwareWebGPU() {
        if (typeof navigator === 'undefined' || typeof navigator.gpu?.requestAdapter !== 'function') {
            return false;
        }
        try {
            const adapter = await navigator.gpu.requestAdapter({powerPreference: 'low-power'});
            if (!adapter || adapter.isFallbackAdapter) {
                return false;
            }
            const info = adapter.info ?? {};
            const signature = `${info.vendor ?? ''} ${info.architecture ?? ''} ${info.device ?? ''} ${info.description ?? ''}`;
            return !SOFTWARE_ADAPTER_PATTERN.test(signature);
        } catch {
            return false;
        }
    }

    /**
     * Creates the WebGPU renderer (or forces hardware WebGL 2 when only a software WebGPU adapter exists),
     * transparent background, and shadows. Call {@link initRenderer} before the first render pass.
     * @param {HTMLElement} host Viewport container element receiving the canvas.
     * @param {{forceWebGL?: boolean}} [options] Backend selection overrides.
     * @returns {WebGPURenderer}
     */
    createRenderer(host, {forceWebGL = false} = {}) {
        const renderer = new WebGPURenderer({
            alpha: true,
            antialias: true,
            powerPreference: 'low-power',
            forceWebGL
        });
        renderer.outputColorSpace = SRGBColorSpace;
        renderer.toneMapping = ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.06;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = PCFShadowMap;
        renderer.domElement.setAttribute('aria-hidden', 'true');
        host.append(renderer.domElement);
        return renderer;
    }

    /**
     * Initializes the WebGPU backend asynchronously (falling back to WebGL 2 automatically when unsupported).
     * @param {WebGPURenderer} renderer Renderer instance created by {@link createRenderer}.
     * @returns {Promise<'webgpu' | 'webgl2'>} Active rendering backend identifier.
     */
    async initRenderer(renderer) {
        await renderer.init();
        return renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl2';
    }

    /**
     * Resizes the drawing buffer to fit the container and caps the pixel ratio.
     * @param {WebGPURenderer} renderer Active renderer instance.
     * @param {number} width Viewport width in CSS pixels.
     * @param {number} height Viewport height in CSS pixels.
     * @param {boolean} mobile Whether the mobile viewport breakpoint is active.
     */
    resizeRenderer(renderer, width, height, mobile) {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.25 : 1.15));
        renderer.setSize(width, height, false);
    }

}
