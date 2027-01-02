import {AnimationWorkspace} from './AnimationWorkspace.js';
import {ModelingWorkspace} from './ModelingWorkspace.js';
import {RuntimePlayerWorkspace} from './RuntimePlayerWorkspace.js';

export class WorkspaceManager {

    constructor({
        host,
        menu,
        sidebar,
        sidebarTools,
        objects,
        groups = null,
        terrain,
        scene,
        mobile,
        animationStore = null,
        getAnimationContext = null,
        onAnimationSceneMutated = null,
        onAnimationStoreChange = null,
        captureProjectDocument = null,
        onOpenExternalPlayer = null,
        onWorkspaceChange = null,
        onMarkerEdit,
        onTerrainEdit,
        onInstanceEdit,
        onInstanceSelect,
        onModelTreeChange,
        onCancelPlacement,
        signal
    }) {
        this.host = host;
        this.sidebar = sidebar;
        this.sidebarTools = sidebarTools;
        this.onMarkerEdit = onMarkerEdit;
        this.onCancelPlacement = onCancelPlacement;
        this.onWorkspaceChange = onWorkspaceChange;
        this.workspaceButtons = menu.querySelectorAll('[data-editor-action="switch-workspace"]');

        this.animation = animationStore
            ? new AnimationWorkspace({
                host,
                store: animationStore,
                getContext: getAnimationContext,
                onSceneMutated: onAnimationSceneMutated,
                onStoreChange: onAnimationStoreChange,
                signal
            })
            : null;

        this.runtimePlayer = new RuntimePlayerWorkspace({
            host,
            captureProjectDocument,
            onOpenExternal: onOpenExternalPlayer,
            signal
        });

        this.modeling = new ModelingWorkspace({
            host,
            sidebar,
            objects,
            groups,
            terrain,
            trail: scene,
            mobile,
            onMarkerEdit,
            onTerrainEdit,
            onInstanceEdit,
            onInstanceSelect,
            onModelTreeChange: () => {
                this.sidebarTools.refreshModels();
                onModelTreeChange?.();
            },
            onCancelPlacement,
            onReveal: (object) => {
                this.switchWorkspace('layout');
                this.sidebarTools.reveal(object);
            },
            signal
        });

        this.sidebarTools.onSelectInstance = (assetId, id) => {
            this.switchWorkspace('modeling');
            this.modeling.selectInstance(assetId, id);
            this.modeling.breadcrumb.focus();
        };

        this.sidebarTools.onSelectModel = (object) => {
            this.switchWorkspace('modeling');
            this.modeling.selectModel(object);
            this.modeling.breadcrumb.focus();
        };

        this.sidebarTools.onSelectMarker = (markerId) => {
            this.switchWorkspace('modeling');
            this.modeling.selectMarker(markerId);
            this.modeling.breadcrumb.focus();
        };

        this.switchWorkspace('layout');
    }

    /**
     * Returns whether the Modeling workspace is currently active.
     */
    get isModelingActive() {
        return this.modeling.active;
    }

    /**
     * Returns whether the Animation workspace is currently active.
     */
    get isAnimationActive() {
        return Boolean(this.animation?.active);
    }

    /**
     * Returns whether the inline Runtime-Player workspace is currently active.
     */
    get isRuntimePlayerActive() {
        return Boolean(this.runtimePlayer?.active);
    }

    /**
     * Returns the marker ID currently selected in Modeling, if any.
     */
    get selectedMarkerId() {
        return this.modeling.selectedMarkerId;
    }

    /**
     * Returns the scatter placement ID currently selected in Modeling, if any.
     */
    get selectedPlacementId() {
        return this.modeling.selectedPlacementId;
    }

    /**
     * Returns the GLB model node currently selected in Modeling, if any.
     */
    get selectedModel() {
        return this.modeling.selectedModel;
    }

    /**
     * Switches between Layout, Modeling, Animation, and Runtime-Player workspaces and updates button state.
     */
    switchWorkspace(workspace) {
        this.onCancelPlacement?.();
        this.host.dataset.editorWorkspace = workspace;
        this.sidebar.hidden = workspace !== 'layout';
        this.modeling.setActive(workspace === 'modeling');
        this.animation?.setActive(workspace === 'animation');
        this.runtimePlayer?.setActive(workspace === 'runtime-player');
        if (workspace === 'layout') {
            this.sidebarTools.refreshRows();
        } else if (workspace === 'modeling') {
            this.modeling.syncHierarchy();
        }
        for (const button of this.workspaceButtons) {
            if (workspace === button.dataset.workspace) {
                button.setAttribute('aria-current', 'true');
            } else {
                button.removeAttribute('aria-current');
            }
        }
        this.onWorkspaceChange?.(workspace);
        if (workspace !== 'runtime-player') {
            this.onMarkerEdit?.();
        }
    }

    /**
     * Switches to Layout, reveals the Terrain node, opens its PBR Texture Template section,
     * and temporarily highlights the template selector.
     */
    focusTerrainMaterial() {
        this.switchWorkspace('layout');
        this.sidebarTools.revealTerrainMaterial();
    }

    /**
     * Opens or collapses a Layout sidebar panel, switching back from Modeling, Animation, or Runtime-Player if needed.
     */
    togglePanel(panelKey) {
        if (this.modeling.active || this.isAnimationActive || this.isRuntimePlayerActive) {
            this.switchWorkspace('layout');
            this.sidebarTools.show(panelKey);
        } else {
            this.sidebarTools.toggle(panelKey);
        }
    }

    /**
     * Synchronizes Modeling group options, animation targets, and marker state after Layout hierarchy edits.
     */
    syncHierarchy() {
        this.modeling.syncHierarchy();
        if (this.animation?.active) {
            this.animation.refresh();
        }
    }

    /**
     * Refreshes Layout, Modeling, and Animation views after importing or switching a scene.
     */
    refresh() {
        this.sidebarTools.refresh();
        this.modeling.refresh();
        this.animation?.refresh();
    }

}
