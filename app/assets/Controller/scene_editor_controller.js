import {Controller} from '@hotwired/stimulus';
import {SceneEditor} from './Editor/SceneEditor.js';

/* stimulusFetch: 'lazy' */
export default class SceneEditorController extends Controller {
    static targets = ['viewport', 'sidebar', 'panel', 'menu'];

    /** Starts the scene editor in the fullscreen container. */
    connect() {
        this.editor = new SceneEditor(this.element, {
            viewport: this.viewportTarget,
            sidebar: this.sidebarTarget,
            cameraPanel: this.panelTarget,
            menu: this.menuTarget
        });
    }

    /** Releases the editor when the controller disconnects. */
    disconnect() {
        this.editor?.dispose();
        this.editor = null;
    }
}
