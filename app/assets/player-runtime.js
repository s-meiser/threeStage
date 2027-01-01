import {InteractionController} from './Player/InteractionController.js';
import {PlayerDemoPage} from './Player/PlayerDemoPage.js';
import {PlayerManifestLoader} from './Player/PlayerManifestLoader.js';
import {ThreeStageElement} from './Player/ThreeStageElement.js';
import {ThreeStagePlayer} from './Player/ThreeStagePlayer.js';

ThreeStageElement.register();

if (typeof window !== 'undefined') {
    window.ThreeStage = {
        ThreeStagePlayer,
        ThreeStageElement,
        InteractionController,
        PlayerManifestLoader
    };
}

const bootDemo = () => {
    const demoRoot = document.querySelector('[data-threestage-demo]');
    if (demoRoot) {
        new PlayerDemoPage(demoRoot).start();
    }
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootDemo, {once: true});
} else {
    bootDemo();
}

export {
    InteractionController,
    PlayerManifestLoader,
    ThreeStageElement,
    ThreeStagePlayer
};
