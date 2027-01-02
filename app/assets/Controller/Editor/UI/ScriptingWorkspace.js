import {Raycaster, Vector2} from 'three';
import {AnimationEvaluator} from '../Animation/AnimationEvaluator.js';
import {SCRIPT_TEMPLATES} from '../Data/Constants.js';
import {ScriptRuntime} from '../Scripting/ScriptRuntime.js';

/**
 * Interactive JavaScript Scripting Workspace docked alongside the 3D viewport.
 * Provides multi-script management, target binding, ready-to-use game snippets, lightweight
 * real-time syntax highlighting, a live console, and a non-destructive live Test-Run mode
 * (with `ctx.ui` HUD preview, `onUpdate`, `onClick` raycasting, and automatic scene restore).
 */
export class ScriptingWorkspace {

    /**
     * @param {object} options Workspace collaborators and callbacks.
     * @param {HTMLElement} options.host Root `.trail-viewer` container.
     * @param {HTMLElement} options.viewport 3D viewport container receiving HUD overlays and click raycasts.
     * @param {import('../Scripting/ScriptStore.js').ScriptStore} options.store Active scene script store.
     * @param {() => object} options.getContext Returns `{scene, controls, groups, markers, cameraPanel}`.
     * @param {(clip?: string | null, opts?: object) => boolean} [options.onPlayAnimation] Starts editor animation preview.
     * @param {() => void} [options.onPauseAnimation] Pauses editor animation preview.
     * @param {() => void} [options.onStopAnimation] Stops editor animation preview.
     * @param {(seconds: number, clip?: string | null) => void} [options.onSetAnimationTime] Seeks animation preview.
     * @param {(sceneId: string) => void} [options.onSwitchScene] Switches active project scene.
     * @param {() => void} options.onSceneMutated Requests a viewport redraw.
     * @param {() => void} options.onStoreChange Records undo history after script edits.
     * @param {AbortSignal} options.signal Editor lifecycle abort signal.
     */
    constructor({
        host,
        viewport,
        store,
        getContext,
        onPlayAnimation = () => false,
        onPauseAnimation = () => {},
        onStopAnimation = () => {},
        onSetAnimationTime = () => {},
        onSwitchScene = () => {},
        onSceneMutated,
        onStoreChange,
        signal
    }) {
        this.host = host;
        this.viewport = viewport;
        this.store = store;
        this.getContext = getContext;
        this.onPlayAnimation = onPlayAnimation;
        this.onPauseAnimation = onPauseAnimation;
        this.onStopAnimation = onStopAnimation;
        this.onSetAnimationTime = onSetAnimationTime;
        this.onSwitchScene = onSwitchScene;
        this.onSceneMutated = onSceneMutated;
        this.onStoreChange = onStoreChange;
        this.signal = signal;

        this.root = host.querySelector('[data-scripting-workspace]');
        this.active = false;
        this.running = false;
        this.loopFrame = null;
        this.lastTick = null;
        this.preRunSnapshot = null;
        this.historyDebounce = null;
        this.raycaster = new Raycaster();
        this.pointerNdc = new Vector2();
        this.pointerDownPos = null;
        this.evaluator = new AnimationEvaluator();
        this.consoleEntries = [];

        if (!this.root) {
            return;
        }

        this.resizer = this.root.querySelector('[data-scripting-resizer]');
        this.scriptSelect = this.root.querySelector('[data-scripting-select]');
        this.addButton = this.root.querySelector('[data-scripting-add]');
        this.renameButton = this.root.querySelector('[data-scripting-rename]');
        this.deleteButton = this.root.querySelector('[data-scripting-delete]');
        this.runButton = this.root.querySelector('[data-scripting-run]');
        this.runLabel = this.root.querySelector('[data-scripting-run-label]');
        this.stopButton = this.root.querySelector('[data-scripting-stop]');
        this.enabledCheckbox = this.root.querySelector('[data-scripting-enabled]');
        this.statusBadge = this.root.querySelector('[data-scripting-status]');
        this.metaBar = this.root.querySelector('[data-scripting-meta]');
        this.targetSelect = this.root.querySelector('[data-scripting-target]');
        this.templateSelect = this.root.querySelector('[data-scripting-template]');
        this.applyTemplateButton = this.root.querySelector('[data-scripting-apply-template]');
        this.emptyState = this.root.querySelector('[data-scripting-empty]');
        this.quickNewButton = this.root.querySelector('[data-scripting-quick-new]');
        this.quickHudButton = this.root.querySelector('[data-scripting-quick-hud]');
        this.editorWrap = this.root.querySelector('[data-scripting-editor-wrap]');
        this.gutter = this.root.querySelector('[data-scripting-gutter]');
        this.highlight = this.root.querySelector('[data-scripting-highlight]');
        this.textarea = this.root.querySelector('[data-scripting-code]');
        this.drawerTabs = Array.from(this.root.querySelectorAll('[data-scripting-tab]'));
        this.consoleClearButton = this.root.querySelector('[data-scripting-clear-console]');
        this.consoleOutput = this.root.querySelector('[data-scripting-console]');
        this.apiPanel = this.root.querySelector('[data-scripting-api]');

        this.runtime = new ScriptRuntime({
            host: this.viewport,
            getSceneContext: () => this.getContext(),
            onPlayAnimation: (clip, opts) => this.onPlayAnimation(clip, opts),
            onPauseAnimation: () => this.onPauseAnimation(),
            onStopAnimation: () => this.onStopAnimation(),
            onSetAnimationTime: (seconds, clip) => this.onSetAnimationTime(seconds, clip),
            onSwitchScene: (sceneId) => {
                this.appendConsole('log', 'Runtime', `Szenenwechsel angefordert: „${sceneId}“ (aktiv im Runtime-Player & Export).`);
                return this.onSwitchScene(sceneId);
            },
            onSceneMutated: () => this.onSceneMutated?.(),
            onConsole: (level, scriptName, message) => this.appendConsole(level, scriptName, message)
        });

        this.populateTemplates();
        this.bindEvents();
    }

    /**
     * Populates the built-in code template selector from `SCRIPT_TEMPLATES`.
     */
    populateTemplates() {
        if (!this.templateSelect) {
            return;
        }
        this.templateSelect.textContent = '';
        for (const tpl of SCRIPT_TEMPLATES) {
            const option = document.createElement('option');
            option.value = tpl.id;
            option.textContent = tpl.label;
            option.title = tpl.description;
            this.templateSelect.append(option);
        }
    }

    /**
     * Attaches UI, code editing, resizer, shortcut, and viewport click listeners.
     */
    bindEvents() {
        const opts = {signal: this.signal};

        this.scriptSelect?.addEventListener('change', () => {
            this.store.setActiveScript(this.scriptSelect.value);
            this.renderEditor();
        }, opts);

        this.addButton?.addEventListener('click', () => {
            this.createScriptWithTemplate('lifecycle');
        }, opts);

        this.quickNewButton?.addEventListener('click', () => {
            this.createScriptWithTemplate('lifecycle');
        }, opts);

        this.quickHudButton?.addEventListener('click', () => {
            this.createScriptWithTemplate('nova-celestial-hud', 'Nova Celestial HUD');
        }, opts);

        this.renameButton?.addEventListener('click', () => {
            const active = this.store.getActiveScript();
            if (!active) {
                return;
            }
            const next = window.prompt('Neuer Skriptname:', active.name);
            if (next === null || !next.trim()) {
                return;
            }
            this.store.updateScript(active.id, {name: next.trim()});
            this.onStoreChange?.();
            this.render();
        }, opts);

        this.deleteButton?.addEventListener('click', () => {
            const active = this.store.getActiveScript();
            if (!active) {
                return;
            }
            if (this.running) {
                this.stopTestRun();
            }
            this.store.removeScript(active.id);
            this.onStoreChange?.();
            this.render();
        }, opts);

        this.enabledCheckbox?.addEventListener('change', () => {
            const active = this.store.getActiveScript();
            if (!active) {
                return;
            }
            this.store.updateScript(active.id, {enabled: this.enabledCheckbox.checked});
            this.onStoreChange?.();
        }, opts);

        this.targetSelect?.addEventListener('change', () => {
            const active = this.store.getActiveScript();
            if (!active) {
                return;
            }
            const raw = this.targetSelect.value;
            if (raw === 'scene|') {
                this.store.updateScript(active.id, {targetType: 'scene', targetId: '', targetLabel: 'Aktive Szene'});
            } else {
                const sep = raw.indexOf('|');
                const targetId = sep >= 0 ? raw.slice(sep + 1) : raw;
                const label = this.targetSelect.selectedOptions[0]?.textContent?.trim() || targetId;
                this.store.updateScript(active.id, {targetType: 'object', targetId, targetLabel: label});
            }
            this.onStoreChange?.();
        }, opts);

        this.applyTemplateButton?.addEventListener('click', () => {
            const tpl = SCRIPT_TEMPLATES.find((entry) => entry.id === this.templateSelect?.value);
            if (!tpl) {
                return;
            }
            let active = this.store.getActiveScript();
            if (!active) {
                active = this.store.addScript({name: tpl.label, templateId: tpl.id});
            } else {
                this.store.updateScript(active.id, {code: tpl.code});
            }
            this.onStoreChange?.();
            this.render();
        }, opts);

        this.runButton?.addEventListener('click', () => {
            this.startTestRun();
        }, opts);

        this.stopButton?.addEventListener('click', () => {
            this.stopTestRun();
        }, opts);

        this.textarea?.addEventListener('input', () => {
            const active = this.store.getActiveScript();
            if (!active) {
                return;
            }
            this.store.updateScript(active.id, {code: this.textarea.value});
            this.syncCodeHighlight();
            this.scheduleHistoryRecord();
        }, opts);

        this.textarea?.addEventListener('scroll', () => {
            if (this.highlight) {
                this.highlight.scrollTop = this.textarea.scrollTop;
                this.highlight.scrollLeft = this.textarea.scrollLeft;
            }
            if (this.gutter) {
                this.gutter.scrollTop = this.textarea.scrollTop;
            }
        }, opts);

        this.textarea?.addEventListener('keydown', (event) => {
            if (event.key === 'Tab') {
                event.preventDefault();
                const start = this.textarea.selectionStart;
                const end = this.textarea.selectionEnd;
                const value = this.textarea.value;
                this.textarea.value = `${value.slice(0, start)}    ${value.slice(end)}`;
                this.textarea.selectionStart = start + 4;
                this.textarea.selectionEnd = start + 4;
                const active = this.store.getActiveScript();
                if (active) {
                    this.store.updateScript(active.id, {code: this.textarea.value});
                }
                this.syncCodeHighlight();
                this.scheduleHistoryRecord();
            } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault();
                this.startTestRun();
            }
        }, opts);

        for (const tab of this.drawerTabs) {
            tab.addEventListener('click', () => {
                const mode = tab.dataset.scriptingTab;
                for (const item of this.drawerTabs) {
                    item.classList.toggle('is-active', item === tab);
                }
                if (this.consoleOutput) {
                    this.consoleOutput.hidden = mode !== 'console';
                }
                if (this.apiPanel) {
                    this.apiPanel.hidden = mode !== 'api';
                }
            }, opts);
        }

        this.consoleClearButton?.addEventListener('click', () => {
            this.consoleEntries = [];
            this.renderConsole();
        }, opts);

        this.bindViewportClickEvents(opts);
        this.bindResizerEvents(opts);
    }

    /**
     * Routes clean clicks (without orbit dragging) inside the 3D viewport to running scripts' `onClick`.
     * @param {{signal: AbortSignal}} opts Listener options.
     */
    bindViewportClickEvents(opts) {
        this.viewport?.addEventListener('pointerdown', (event) => {
            if (!this.active || !this.running || event.button !== 0) {
                return;
            }
            if (event.target instanceof HTMLElement && event.target.closest('[data-threestage-hud]')) {
                return;
            }
            this.pointerDownPos = {x: event.clientX, y: event.clientY};
        }, opts);

        this.viewport?.addEventListener('pointerup', (event) => {
            if (!this.active || !this.running || !this.pointerDownPos || event.button !== 0) {
                this.pointerDownPos = null;
                return;
            }
            const dx = event.clientX - this.pointerDownPos.x;
            const dy = event.clientY - this.pointerDownPos.y;
            this.pointerDownPos = null;
            if (Math.hypot(dx, dy) > 6) {
                return;
            }
            if (event.target instanceof HTMLElement && event.target.closest('[data-threestage-hud]')) {
                return;
            }
            this.dispatchViewportClick(event);
        }, opts);
    }

    /**
     * Raycasts the 3D viewport at the pointer coordinates and passes the hit to `ScriptRuntime.dispatchClick`.
     * @param {PointerEvent} event Pointer event on viewport.
     */
    dispatchViewportClick(event) {
        const ctx = this.getContext();
        const canvas = ctx?.scene?.renderer?.domElement;
        const camera = ctx?.scene?.camera?.object;
        if (!canvas || !camera) {
            return;
        }
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
            return;
        }
        this.pointerNdc.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1
        );
        this.raycaster.setFromCamera(this.pointerNdc, camera);

        const candidates = [];
        if (ctx.scene.props) {
            candidates.push(ctx.scene.props);
        }
        if (ctx.markers?.group) {
            candidates.push(ctx.markers.group);
        }
        if (ctx.groups?.nodes) {
            for (const node of ctx.groups.nodes.values()) {
                candidates.push(node);
            }
        }

        const hits = this.raycaster.intersectObjects(candidates, true);
        if (hits.length === 0) {
            this.runtime.dispatchClick({object: null, name: '', markerId: null, point: null});
            return;
        }

        const first = hits[0];
        let target = first.object;
        let markerId = null;
        let cursor = first.object;
        while (cursor) {
            if (cursor.userData?.markerId) {
                markerId = cursor.userData.markerId;
                target = cursor;
                break;
            }
            if (cursor.userData?.projectKey) {
                target = cursor;
                break;
            }
            cursor = cursor.parent;
        }

        this.runtime.dispatchClick({
            object: target,
            name: target?.name || '',
            markerId,
            point: first.point.clone()
        });
    }

    /**
     * Enables horizontal dragging of the left splitter edge to resize the Scripting Studio panel.
     * @param {{signal: AbortSignal}} opts Listener options.
     */
    bindResizerEvents(opts) {
        let startX = 0;
        let startWidth = 0;
        let resizing = false;

        this.resizer?.addEventListener('pointerdown', (event) => {
            if (event.button !== 0 || !this.root) {
                return;
            }
            resizing = true;
            startX = event.clientX;
            startWidth = this.root.getBoundingClientRect().width;
            this.resizer.setPointerCapture(event.pointerId);
        }, opts);

        this.resizer?.addEventListener('pointermove', (event) => {
            if (!resizing || !this.root) {
                return;
            }
            const delta = startX - event.clientX;
            const maxW = Math.max(380, Math.round(window.innerWidth * 0.72));
            const nextWidth = Math.max(340, Math.min(maxW, Math.round(startWidth + delta)));
            this.root.style.setProperty('--scripting-panel-width', `${nextWidth}px`);
        }, opts);

        const stopResize = (event) => {
            if (!resizing) {
                return;
            }
            resizing = false;
            if (this.resizer?.hasPointerCapture(event.pointerId)) {
                this.resizer.releasePointerCapture(event.pointerId);
            }
        };
        this.resizer?.addEventListener('pointerup', stopResize, opts);
        this.resizer?.addEventListener('pointercancel', stopResize, opts);
    }

    /**
     * Activates or deactivates the Scripting workspace (stops any active test-run on leave).
     * @param {boolean} active True when entering the Scripting tab.
     */
    setActive(active) {
        this.active = Boolean(active);
        if (!this.root) {
            return;
        }
        this.root.hidden = !this.active;
        if (!this.active) {
            if (this.running) {
                this.stopTestRun();
            }
            return;
        }
        this.refresh();
    }

    /**
     * Refreshes target selectors and script editor view after scene load/switch/undo.
     */
    refresh() {
        if (!this.root) {
            return;
        }
        if (this.running) {
            this.stopTestRun({restore: false});
        }
        this.populateTargetOptions();
        this.render();
    }

    /**
     * Creates a new script from a template ID and switches focus into the code editor.
     * @param {string} templateId Key from `SCRIPT_TEMPLATES`.
     * @param {string} [customName] Optional custom script display name.
     */
    createScriptWithTemplate(templateId, customName = '') {
        this.store.addScript({name: customName, templateId});
        this.onStoreChange?.();
        this.render();
        this.textarea?.focus();
    }

    /**
     * Populates the target selector with `Aktive Szene` plus all scene objects, groups, and markers.
     */
    populateTargetOptions() {
        if (!this.targetSelect) {
            return;
        }
        this.targetSelect.textContent = '';

        const sceneOpt = document.createElement('option');
        sceneOpt.value = 'scene|';
        sceneOpt.textContent = 'Aktive Szene (Global)';
        this.targetSelect.append(sceneOpt);

        const sections = this.evaluator.collectTargets(this.getContext());
        for (const section of sections) {
            const objectsOnly = section.targets.filter((t) => t.targetType === 'object');
            if (objectsOnly.length === 0) {
                continue;
            }
            const group = document.createElement('optgroup');
            group.label = section.group;
            for (const target of objectsOnly) {
                const option = document.createElement('option');
                option.value = `object|${target.targetId}`;
                option.textContent = target.targetLabel;
                group.append(option);
            }
            this.targetSelect.append(group);
        }
    }

    /**
     * Starts (or restarts) a non-destructive live test-run of all enabled scripts in the Editor viewport.
     */
    startTestRun() {
        if (this.running) {
            this.stopTestRun();
        }
        if (!this.store.hasRunnableScripts()) {
            this.appendConsole('warn', 'Editor', 'Keine aktiven Skripte zum Ausführen vorhanden.');
            this.updateRunState('idle', 'Kein aktives Skript');
            return;
        }

        this.preRunSnapshot = this.captureSceneRestoreState();
        this.consoleEntries = [];
        this.renderConsole();

        const {started, errors} = this.runtime.start(this.store.listScripts());
        if (started === 0 && errors > 0) {
            this.restoreSceneState(this.preRunSnapshot);
            this.preRunSnapshot = null;
            this.updateRunState('error', `${errors} Fehler`);
            return;
        }

        this.running = true;
        this.lastTick = performance.now();
        this.updateRunState(errors > 0 ? 'error' : 'running', errors > 0 ? `Läuft (${errors} Fehler)` : 'Läuft (Testmodus)');
        this.scheduleTestLoop();
    }

    /**
     * Stops the active test-run, clears the HUD overlay, and restores the pre-run scene transforms/camera.
     * @param {{restore?: boolean}} [options] Whether to restore the pre-run snapshot.
     */
    stopTestRun({restore = true} = {}) {
        if (this.loopFrame !== null) {
            cancelAnimationFrame(this.loopFrame);
            this.loopFrame = null;
        }
        this.onStopAnimation?.();
        this.runtime.stop();
        this.running = false;
        this.lastTick = null;

        if (restore && this.preRunSnapshot) {
            this.restoreSceneState(this.preRunSnapshot);
        }
        this.preRunSnapshot = null;
        this.updateRunState('idle', 'Bereit');
        this.onSceneMutated?.();
    }

    /**
     * Drives `ScriptRuntime.update(dt)` smoothly while an `onUpdate` hook is running in test mode.
     */
    scheduleTestLoop() {
        if (!this.running || !this.runtime.hasUpdateLoop || this.loopFrame !== null) {
            return;
        }
        this.loopFrame = requestAnimationFrame((now) => {
            this.loopFrame = null;
            if (!this.running || !this.active) {
                return;
            }
            const dt = this.lastTick === null ? 0 : Math.min(0.1, (now - this.lastTick) / 1000);
            this.lastTick = now;
            if (this.runtime.update(dt)) {
                this.scheduleTestLoop();
            }
        });
    }

    /**
     * Captures transforms, visibility, camera pose, and wind settings before test-run so stopping restores cleanly.
     * @returns {object}
     */
    captureSceneRestoreState() {
        const ctx = this.getContext();
        const transforms = [];
        const collect = (node) => {
            if (!node) {
                return;
            }
            transforms.push({
                object: node,
                position: node.position.toArray(),
                rotation: [node.rotation.x, node.rotation.y, node.rotation.z],
                scale: node.scale.toArray(),
                visible: node.visible
            });
        };
        for (const model of ctx?.scene?.props?.children ?? []) {
            collect(model);
        }
        if (ctx?.groups?.nodes) {
            for (const group of ctx.groups.nodes.values()) {
                collect(group);
            }
        }
        if (ctx?.markers?.nodes) {
            for (const entry of ctx.markers.nodes.values()) {
                collect(entry.root);
            }
        }
        const cam = ctx?.scene?.camera?.object;
        const target = ctx?.controls?.target ?? ctx?.scene?.camera?.target;
        return {
            transforms,
            cameraPosition: cam ? cam.position.toArray() : null,
            cameraTarget: target ? target.toArray() : null,
            windConfig: ctx?.scene?.wind?.config ? {...ctx.scene.wind.config} : null
        };
    }

    /**
     * Restores scene state captured prior to a test-run.
     * @param {object} snapshot State returned by `captureSceneRestoreState()`.
     */
    restoreSceneState(snapshot) {
        if (!snapshot) {
            return;
        }
        const ctx = this.getContext();
        for (const item of snapshot.transforms ?? []) {
            item.object.position.fromArray(item.position);
            item.object.rotation.set(item.rotation[0], item.rotation[1], item.rotation[2]);
            item.object.scale.fromArray(item.scale);
            item.object.visible = item.visible;
        }
        if (snapshot.cameraPosition && ctx?.scene?.camera?.object) {
            ctx.scene.camera.object.position.fromArray(snapshot.cameraPosition);
            if (snapshot.cameraTarget) {
                ctx.scene.camera.target?.fromArray(snapshot.cameraTarget);
                ctx.controls?.target?.fromArray(snapshot.cameraTarget);
                ctx.controls?.update?.();
            }
        }
        if (snapshot.windConfig && ctx?.scene?.wind) {
            ctx.scene.wind.setConfig(snapshot.windConfig);
        }
        ctx?.scene?.markShadowsDirty?.();
    }

    /**
     * Updates the run/stop buttons and status pill.
     * @param {'idle' | 'running' | 'error'} state Visual badge state.
     * @param {string} text Status label.
     */
    updateRunState(state, text) {
        if (this.statusBadge) {
            this.statusBadge.dataset.state = state;
            this.statusBadge.textContent = text;
        }
        if (this.runLabel) {
            this.runLabel.textContent = this.running ? 'Neu starten' : 'Testen';
        }
        if (this.stopButton) {
            this.stopButton.disabled = !this.running;
        }
    }

    /**
     * Renders script list, target dropdown, code editor, syntax overlay, and console.
     */
    render() {
        this.renderScriptList();
        this.renderEditor();
        this.renderConsole();
    }

    /**
     * Syncs the top script selector dropdown and action button disabled states.
     */
    renderScriptList() {
        const scripts = this.store.listScripts();
        const active = this.store.getActiveScript();
        if (this.scriptSelect) {
            this.scriptSelect.textContent = '';
            if (scripts.length === 0) {
                const emptyOpt = document.createElement('option');
                emptyOpt.value = '';
                emptyOpt.textContent = 'Kein Skript';
                this.scriptSelect.append(emptyOpt);
                this.scriptSelect.disabled = true;
            } else {
                this.scriptSelect.disabled = false;
                for (const script of scripts) {
                    const option = document.createElement('option');
                    option.value = script.id;
                    option.textContent = script.enabled ? script.name : `${script.name} (deaktiviert)`;
                    this.scriptSelect.append(option);
                }
                if (active) {
                    this.scriptSelect.value = active.id;
                }
            }
        }
        if (this.renameButton) {
            this.renameButton.disabled = !active;
        }
        if (this.deleteButton) {
            this.deleteButton.disabled = !active;
        }
    }

    /**
     * Updates the editor body, target selector, and highlighted code view for the active script.
     */
    renderEditor() {
        const active = this.store.getActiveScript();
        const hasScript = Boolean(active);

        if (this.emptyState) {
            this.emptyState.hidden = hasScript;
        }
        if (this.editorWrap) {
            this.editorWrap.hidden = !hasScript;
        }
        if (this.metaBar) {
            this.metaBar.hidden = !hasScript;
        }
        if (this.enabledCheckbox) {
            this.enabledCheckbox.disabled = !hasScript;
            this.enabledCheckbox.checked = Boolean(active?.enabled);
        }
        if (!active) {
            return;
        }

        if (this.targetSelect) {
            const desired = active.targetType === 'object' && active.targetId
                ? `object|${active.targetId}`
                : 'scene|';
            const exists = Array.from(this.targetSelect.options).some((opt) => opt.value === desired);
            this.targetSelect.value = exists ? desired : 'scene|';
        }
        if (this.textarea && this.textarea.value !== active.code) {
            this.textarea.value = active.code;
        }
        this.syncCodeHighlight();
    }

    /**
     * Updates synchronized line numbers and lightweight regex-based JS syntax highlighting.
     */
    syncCodeHighlight() {
        if (!this.textarea || !this.highlight || !this.gutter) {
            return;
        }
        const source = this.textarea.value;
        const lineCount = Math.max(1, source.split('\n').length);
        const lines = [];
        for (let i = 1; i <= lineCount; i++) {
            lines.push(String(i));
        }
        this.gutter.textContent = lines.join('\n');
        this.highlight.innerHTML = `${this.highlightJavaScript(source)}\n`;
        this.highlight.scrollTop = this.textarea.scrollTop;
        this.highlight.scrollLeft = this.textarea.scrollLeft;
    }

    /**
     * Highlights JavaScript comments, strings, numbers, keywords, and ThreeStage lifecycle hooks safely.
     * @param {string} code Raw JavaScript text.
     * @returns {string} Escaped HTML markup for the syntax backdrop.
     */
    highlightJavaScript(code) {
        const escape = (str) => str
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');

        const tokenRegex = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|`(?:\\[\s\S]|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\b(?:const|let|var|function|return|if|else|for|while|switch|case|break|continue|new|typeof|true|false|null|undefined|async|await|try|catch)\b|\b(?:onStart|onUpdate|onClick|onStop|ctx|THREE)\b|\b\d+(?:\.\d+)?\b)/g;

        let html = '';
        let lastIndex = 0;
        for (const match of code.matchAll(tokenRegex)) {
            const index = match.index ?? 0;
            if (index > lastIndex) {
                html += escape(code.slice(lastIndex, index));
            }
            const token = match[0];
            let cls = 'tok-kw';
            if (token.startsWith('//') || token.startsWith('/*')) {
                cls = 'tok-comment';
            } else if (token.startsWith('"') || token.startsWith('\'') || token.startsWith('`')) {
                cls = 'tok-string';
            } else if (/^\d/.test(token)) {
                cls = 'tok-number';
            } else if (['onStart', 'onUpdate', 'onClick', 'onStop', 'ctx', 'THREE'].includes(token)) {
                cls = 'tok-api';
            }
            html += `<span class="${cls}">${escape(token)}</span>`;
            lastIndex = index + token.length;
        }
        if (lastIndex < code.length) {
            html += escape(code.slice(lastIndex));
        }
        return html;
    }

    /**
     * Appends a timestamped log, warn, or error entry into the live Scripting console.
     * @param {'log' | 'warn' | 'error'} level Severity level.
     * @param {string} scriptName Source script name.
     * @param {string} message Log message.
     */
    appendConsole(level, scriptName, message) {
        const now = new Date();
        const ts = now.toTimeString().slice(0, 8);
        this.consoleEntries.push({level, scriptName, message, ts});
        if (this.consoleEntries.length > 80) {
            this.consoleEntries.shift();
        }
        this.renderConsole();
    }

    /**
     * Renders the console output lines inside the bottom drawer.
     */
    renderConsole() {
        if (!this.consoleOutput) {
            return;
        }
        this.consoleOutput.textContent = '';
        if (this.consoleEntries.length === 0) {
            const empty = document.createElement('p');
            empty.className = 'editor-scripting__console-empty';
            empty.innerHTML = 'Klicke <strong>Testen</strong> (oder <code>Strg+Enter</code>), um Skripte live im Viewport auszuführen.';
            this.consoleOutput.append(empty);
            return;
        }
        for (const entry of this.consoleEntries) {
            const row = document.createElement('div');
            row.className = `editor-scripting__log editor-scripting__log--${entry.level}`;
            const meta = document.createElement('span');
            meta.className = 'editor-scripting__log-meta';
            meta.textContent = `[${entry.ts}] ${entry.scriptName}`;
            const msg = document.createElement('span');
            msg.className = 'editor-scripting__log-msg';
            msg.textContent = entry.message;
            row.append(meta, msg);
            this.consoleOutput.append(row);
        }
        this.consoleOutput.scrollTop = this.consoleOutput.scrollHeight;
    }

    /**
     * Debounces undo-history snapshots while typing in the code editor.
     */
    scheduleHistoryRecord() {
        if (this.historyDebounce !== null) {
            window.clearTimeout(this.historyDebounce);
        }
        this.historyDebounce = window.setTimeout(() => {
            this.historyDebounce = null;
            this.onStoreChange?.();
        }, 450);
    }

    /**
     * Stops any active test-run and removes HUD overlays on editor disposal.
     */
    dispose() {
        if (this.historyDebounce !== null) {
            window.clearTimeout(this.historyDebounce);
            this.historyDebounce = null;
        }
        this.stopTestRun({restore: false});
        this.runtime?.dispose();
    }

}
