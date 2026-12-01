import {ACESFilmicToneMapping, PCFShadowMap, SRGBColorSpace, WebGLRenderer} from 'three';

export class Renderer {

    /**
     * Creates the renderer with a transparent background and a static shadow map.
     */
    createRenderer(host) {
        const renderer = new WebGLRenderer({alpha: true, antialias: true, powerPreference: 'low-power'});
        renderer.outputColorSpace = SRGBColorSpace;
        renderer.toneMapping = ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.06;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = PCFShadowMap;
        renderer.shadowMap.autoUpdate = false;
        renderer.domElement.setAttribute('aria-hidden', 'true');
        host.append(renderer.domElement);
        return renderer;
    }

    /**
     * Resizes the drawing buffer to fit the container and caps the pixel ratio.
     */
    resizeRenderer(renderer, width, height, mobile) {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.45 : 1.3));
        renderer.setSize(width, height, false);
    }

}
