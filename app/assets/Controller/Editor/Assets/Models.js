import {Group} from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Manifest} from './Manifest.js';
import {Resources} from './Resources.js';

export class Models {

    constructor() {
        this.manifest = new Manifest();
        this.resources = new Resources();
    }

    /**
     * Downloads a GLB with the scene's abort signal and parses its embedded resources.
     */
    async loadGlb(loader, url, signal) {
        const response = await fetch(url, {signal});
        if (!response.ok) {
            throw new Error(`Modell fehlt: ${url} (${response.status})`);
        }
        const {scene} = await loader.parseAsync(await response.arrayBuffer(), new URL('.', response.url).href);
        if (signal.aborted) {
            this.resources.disposeObjects(scene);
            signal.throwIfAborted();
        }
        return scene;
    }

    /**
     * Configures an imported prop or grass model for shadow casting and alpha testing.
     */
    async loadModel(loader, url, signal) {
        const scene = await this.loadGlb(loader, url, signal);
        scene.traverse((object) => {
            if (!object.isMesh) {
                return;
            }
            object.castShadow = true;
            object.receiveShadow = true;
            if (object.material.transparent) {
                object.material.transparent = false;
                object.material.alphaTest = .4;
                object.material.depthWrite = true;
            }
        });
        return scene;
    }

    /**
     * Loads a single GLB model on demand without requiring a full batch preload.
     * @param {string} url Fetchable URL of the GLB model.
     * @param {AbortSignal} signal Aborts the download if the scene closes.
     * @returns {Promise<import('three').Group>}
     */
    async loadSingleModel(url, signal) {
        const loader = new GLTFLoader();
        return this.loadModel(loader, url, signal);
    }

    /**
     * Loads a map of model URLs in parallel and retains their resources in a source group for disposal.
     */
    async loadModels(modelUrls, signal) {
        const entries = Object.entries(modelUrls ?? {});
        const sources = new Group();
        const models = {};
        if (entries.length === 0) {
            return {models, sources};
        }

        const loader = new GLTFLoader();
        const results = await Promise.allSettled(entries.map(async ([name, url]) => {
            const model = await this.loadModel(loader, url, signal);
            sources.add(model);
            models[name] = model;
        }));
        const failure = results.find((result) => result.status === 'rejected');
        if (signal.aborted || failure) {
            this.resources.disposeObjects(sources);
            signal.throwIfAborted();
            throw failure.reason;
        }

        return {models, sources};
    }

}
