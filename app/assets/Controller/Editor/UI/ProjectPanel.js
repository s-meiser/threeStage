/**
 * Controls the Projekt & Szenen sidebar panel and the top menu bar project/scene chip,
 * allowing users to rename the project, manage multiple scenes, mark the start scene,
 * and create new scenes (including terrain-free Space scenes).
 */
export class ProjectPanel {

    /**
     * @param {object} options Panel elements, project store, template registry, and scene callbacks.
     * @param {HTMLElement} options.sidebar Sidebar root element.
     * @param {HTMLElement} options.menu Menu bar element containing the active project/scene chip.
     * @param {import('../Data/ProjectWorkspace.js').ProjectWorkspace} options.projectWorkspace Multi-scene project store.
     * @param {import('../Templates/TemplateRegistry.js').TemplateRegistry} options.templateRegistry Registered templates.
     * @param {(sceneId: string) => void} options.onSwitchScene Switches the active scene.
     * @param {(options: {name: string, templateId: string}) => void} options.onAddScene Adds and activates a new scene.
     * @param {(sceneId: string) => void} options.onDuplicateScene Duplicates a scene.
     * @param {(sceneId: string) => void} options.onRemoveScene Removes a scene.
     * @param {() => void} [options.onProjectMetaChange] Called when project/scene names or start scene change.
     * @param {AbortSignal} options.signal Cleans up DOM event listeners.
     */
    constructor({
        sidebar,
        menu,
        projectWorkspace,
        templateRegistry,
        onSwitchScene,
        onAddScene,
        onDuplicateScene,
        onRemoveScene,
        onProjectMetaChange = null,
        signal
    }) {
        this.projectWorkspace = projectWorkspace;
        this.templateRegistry = templateRegistry;
        this.onSwitchScene = onSwitchScene;
        this.onAddScene = onAddScene;
        this.onDuplicateScene = onDuplicateScene;
        this.onRemoveScene = onRemoveScene;
        this.onProjectMetaChange = onProjectMetaChange;

        this.view = sidebar.querySelector('[data-editor-view="project"]');
        this.projectNameInput = this.view?.querySelector('[data-project-name]') ?? null;
        this.activeSceneNameInput = this.view?.querySelector('[data-project-active-scene-name]') ?? null;
        this.sceneList = this.view?.querySelector('[data-project-scenes]') ?? null;
        this.sceneCountLabel = this.view?.querySelector('[data-project-scene-count]') ?? null;
        this.sceneRowTemplate = sidebar.querySelector('[data-project-scene-template]');
        this.addForm = this.view?.querySelector('[data-project-add-form]') ?? null;
        this.newSceneNameInput = this.view?.querySelector('[data-project-new-scene-name]') ?? null;
        this.newSceneTemplateSelect = this.view?.querySelector('[data-project-new-scene-template]') ?? null;

        this.menuChipLabel = menu.querySelector('[data-editor-project-chip-label]');

        this.populateTemplateOptions();
        this.bindEvents(signal);
        this.refresh();
    }

    /**
     * Populates the new-scene template selector from registered templates.
     */
    populateTemplateOptions() {
        if (!this.newSceneTemplateSelect) {
            return;
        }
        const templates = this.templateRegistry.list();
        const options = templates.map(({id, label}) => {
            const option = document.createElement('option');
            option.value = id;
            option.textContent = label;
            return option;
        });
        this.newSceneTemplateSelect.replaceChildren(...options);
        if (this.templateRegistry.get('space')) {
            this.newSceneTemplateSelect.value = 'space';
        }
    }

    /**
     * Connects form inputs, scene row click actions, and new-scene submission.
     * @param {AbortSignal} signal Cleanup signal.
     */
    bindEvents(signal) {
        this.projectNameInput?.addEventListener('change', () => {
            this.projectWorkspace.setProjectName(this.projectNameInput.value);
            this.refresh();
            this.onProjectMetaChange?.();
        }, {signal});

        this.activeSceneNameInput?.addEventListener('change', () => {
            const active = this.projectWorkspace.getActiveScene();
            if (active && this.projectWorkspace.renameScene(active.id, this.activeSceneNameInput.value)) {
                this.refresh();
                this.onProjectMetaChange?.();
            }
        }, {signal});

        this.sceneList?.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-scene-action]');
            if (!button) {
                return;
            }
            const item = button.closest('[data-scene-id]');
            const sceneId = item?.dataset.sceneId;
            if (!sceneId) {
                return;
            }
            switch (button.dataset.sceneAction) {
                case 'select':
                    this.onSwitchScene(sceneId);
                    break;
                case 'set-start':
                    this.projectWorkspace.setStartScene(sceneId);
                    this.refresh();
                    this.onProjectMetaChange?.();
                    break;
                case 'duplicate':
                    this.onDuplicateScene(sceneId);
                    break;
                case 'delete':
                    this.onRemoveScene(sceneId);
                    break;
            }
        }, {signal});

        this.addForm?.addEventListener('submit', (event) => {
            event.preventDefault();
            const templateId = this.newSceneTemplateSelect?.value || 'empty';
            const name = this.newSceneNameInput?.value.trim() || '';
            if (this.newSceneNameInput) {
                this.newSceneNameInput.value = '';
            }
            this.onAddScene({name, templateId});
        }, {signal});
    }

    /**
     * Re-renders project inputs, scene list rows, and the top menu bar project/scene badge.
     */
    refresh() {
        const scenes = this.projectWorkspace.listScenes();
        const active = this.projectWorkspace.getActiveScene();

        if (this.projectNameInput && document.activeElement !== this.projectNameInput) {
            this.projectNameInput.value = this.projectWorkspace.name;
        }
        if (this.activeSceneNameInput && document.activeElement !== this.activeSceneNameInput) {
            this.activeSceneNameInput.value = active?.name ?? '';
        }
        if (this.sceneCountLabel) {
            this.sceneCountLabel.textContent = scenes.length === 1 ? '1 Szene' : `${scenes.length} Szenen`;
        }
        if (this.menuChipLabel) {
            const prefix = this.projectWorkspace.bridge?.slug ? '[Bridge] ' : '';
            this.menuChipLabel.textContent = active
                ? `${prefix}${this.projectWorkspace.name} · ${active.name}`
                : `${prefix}${this.projectWorkspace.name}`;
        }

        if (!this.sceneList || !this.sceneRowTemplate) {
            return;
        }

        const rows = scenes.map((scene) => {
            const item = this.sceneRowTemplate.content.firstElementChild.cloneNode(true);
            item.dataset.sceneId = scene.id;

            const selectButton = item.querySelector('[data-scene-action="select"]');
            const icon = item.querySelector('[data-scene-icon]');
            const nameEl = item.querySelector('[data-scene-label]');
            const startBadge = item.querySelector('[data-scene-start-badge]');
            const startButton = item.querySelector('[data-scene-action="set-start"]');
            const deleteButton = item.querySelector('[data-scene-action="delete"]');

            const isActive = scene.id === active?.id;
            const isStart = scene.id === this.projectWorkspace.startSceneId;

            selectButton.setAttribute('aria-pressed', String(isActive));
            selectButton.title = `${scene.name} (${scene.terrainType === 'none' ? 'Weltraum / Ohne Terrain' : 'Terrain'})`;
            nameEl.textContent = scene.name;

            if (icon) {
                icon.className = scene.terrainType === 'none'
                    ? 'fa-solid fa-star'
                    : (scene.terrainType === 'waldweg' ? 'fa-solid fa-tree' : 'fa-solid fa-cube');
            }
            if (startBadge) {
                startBadge.hidden = !isStart;
            }
            if (startButton) {
                startButton.disabled = isStart;
                startButton.title = isStart ? 'Aktive Startszene' : 'Als Startszene festlegen';
            }
            if (deleteButton) {
                deleteButton.disabled = scenes.length <= 1;
            }
            return item;
        });

        this.sceneList.replaceChildren(...rows);
    }

}
