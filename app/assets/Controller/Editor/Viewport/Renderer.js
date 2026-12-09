import {ACESFilmicToneMapping, PCFShadowMap, SRGBColorSpace} from 'three';
import {WebGPURenderer} from 'three/webgpu';

export class Renderer {

    /**
     * Creates the WebGPU renderer (with automatic WebGL 2 fallback), transparent background, and shadows.
     * Call {@link initRenderer} before the first render pass.
     * @param {HTMLElement} host Viewport container element receiving the canvas.
     * @returns {WebGPURenderer}
     */
    createRenderer(host) {
        const renderer = new WebGPURenderer({alpha: true, antialias: true, powerPreference: 'low-power'});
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
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.45 : 1.3));
        renderer.setSize(width, height, false);
    }

}
