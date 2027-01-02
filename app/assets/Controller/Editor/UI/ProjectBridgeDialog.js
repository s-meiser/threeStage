import {ProjectBridgeClient} from '../Data/ProjectBridgeClient.js';

/**
 * Modal dialog for connecting ThreeStage to a local game folder via the Project Bridge API
 * (`Datei → Externes Projekt verbinden…`). Lists mounted sibling folders, initializes new clean
 * ES6 Bridge projects, opens existing `scenes/project.json` files, or disconnects the active bridge.
 */
export class ProjectBridgeDialog {

    /**
     * @param {object} options Dialog callbacks and lifecycle signal.
     * @param {HTMLElement} options.host Root `.trail-viewer` element.
     * @param {() => object | null} options.getActiveBridge Returns active bridge metadata if connected.
     * @param {(slug: string, options?: {createName?: string}) => Promise<void>} options.onConnect Connects and opens a folder.
     * @param {() => void} options.onDisconnect Disconnects the current bridge project.
     * @param {AbortSignal} options.signal Editor lifecycle abort signal.
     */
    constructor({host, getActiveBridge, onConnect, onDisconnect, signal}) {
        this.host = host;
        this.getActiveBridge = getActiveBridge;
        this.onConnect = onConnect;
        this.onDisconnect = onDisconnect;
        this.signal = signal;

        this.client = new ProjectBridgeClient();
        this.dialog = host.querySelector('[data-project-bridge-dialog]');
        if (!this.dialog) {
            return;
        }

        this.activeBanner = this.dialog.querySelector('[data-bridge-active-banner]');
        this.activeLabel = this.dialog.querySelector('[data-bridge-active-label]');
        this.disconnectButton = this.dialog.querySelector('[data-bridge-disconnect]');
        this.statusBox = this.dialog.querySelector('[data-bridge-status]');
        this.filterInput = this.dialog.querySelector('[data-bridge-filter]');
        this.listEl = this.dialog.querySelector('[data-bridge-list]');
        this.refreshButton = this.dialog.querySelector('[data-bridge-refresh]');
        this.createForm = this.dialog.querySelector('[data-bridge-create-form]');
        this.newSlugInput = this.dialog.querySelector('[data-bridge-new-slug]');
        this.newNameInput = this.dialog.querySelector('[data-bridge-new-name]');
        this.createSubmit = this.dialog.querySelector('[data-bridge-create-submit]');
        this.cachedProjects = [];

        this.bindEvents();
    }

    /**
     * Attaches close, refresh, disconnect, and create-project handlers.
     */
    bindEvents() {
        const opts = {signal: this.signal};

        for (const btn of this.dialog.querySelectorAll('[data-bridge-close]')) {
            btn.addEventListener('click', () => this.close(), opts);
        }

        this.dialog.addEventListener('click', (event) => {
            if (event.target === this.dialog) {
                this.close();
            }
        }, opts);

        this.refreshButton?.addEventListener('click', () => {
            void this.loadList();
        }, opts);

        this.filterInput?.addEventListener('input', () => {
            this.renderList();
        }, opts);

        this.disconnectButton?.addEventListener('click', () => {
            this.onDisconnect?.();
            this.syncActiveBanner();
            this.showStatus('Bridge-Verbindung getrennt. Projekt läuft wieder lokal im Browser.', 'info');
            void this.loadList();
        }, opts);

        this.createForm?.addEventListener('submit', (event) => {
            event.preventDefault();
            void this.handleCreate();
        }, opts);
    }

    /**
     * Opens the Project Bridge modal and refreshes the discovered folders list.
     */
    open() {
        if (!this.dialog) {
            return;
        }
        this.hideStatus();
        this.syncActiveBanner();
        if (!this.dialog.open) {
            this.dialog.showModal();
        }
        void this.loadList();
    }

    /**
     * Closes the modal dialog.
     */
    close() {
        if (this.dialog?.open) {
            this.dialog.close();
        }
    }

    /**
     * Updates the active-connection banner inside the modal.
     */
    syncActiveBanner() {
        const active = this.getActiveBridge?.();
        if (!this.activeBanner || !this.activeLabel) {
            return;
        }
        if (active?.slug) {
            this.activeBanner.hidden = false;
            this.activeLabel.textContent = `${active.name || active.slug} (${active.slug}/${active.scenesFile || 'scenes/project.json'})`;
        } else {
            this.activeBanner.hidden = true;
        }
    }

    /**
     * Fetches and renders all available local project folders from `/editor/bridge/projects`.
     */
    async loadList() {
        if (!this.listEl) {
            return;
        }
        this.listEl.textContent = '';
        const loading = document.createElement('li');
        loading.className = 'editor-bridge-dialog__empty';
        loading.textContent = 'Suche lokale Projektordner…';
        this.listEl.append(loading);

        try {
            const payload = await this.client.listProjects(this.signal);
            this.listEl.textContent = '';

            if (!payload.available) {
                this.cachedProjects = [];
                this.showStatus(payload.message || 'Projekt-Bridge ist im Container nicht aktiviert.', 'error');
                return;
            }
            this.cachedProjects = Array.isArray(payload.projects) ? payload.projects : [];
            this.renderList();
        } catch (error) {
            if (error?.name === 'AbortError') {
                return;
            }
            this.listEl.textContent = '';
            this.showStatus(error instanceof Error ? error.message : 'Projektliste konnte nicht geladen werden.', 'error');
        }
    }

    /**
     * Renders the cached project list filtered by the optional search input.
     */
    renderList() {
        if (!this.listEl) {
            return;
        }
        this.listEl.textContent = '';
        const query = (this.filterInput?.value || '').trim().toLowerCase();
        const visible = query
            ? this.cachedProjects.filter((p) => (
                String(p.slug || '').toLowerCase().includes(query)
                || String(p.name || '').toLowerCase().includes(query)
            ))
            : this.cachedProjects;

        if (visible.length === 0) {
            const empty = document.createElement('li');
            empty.className = 'editor-bridge-dialog__empty';
            empty.textContent = query
                ? `Kein Projektordner passend zu „${query}“.`
                : 'Keine Projektordner gefunden. Lege unten einfach ein neues Bridge-Projekt an.';
            this.listEl.append(empty);
            return;
        }

        const activeSlug = this.getActiveBridge?.()?.slug ?? null;
        for (const project of visible) {
            const li = document.createElement('li');
            li.className = 'editor-bridge-dialog__item';
            if (project.slug === activeSlug) {
                li.classList.add('is-active');
            }

            const meta = document.createElement('div');
            meta.className = 'editor-bridge-dialog__item-meta';

            const title = document.createElement('strong');
            title.textContent = project.name || project.slug;

            const sub = document.createElement('span');
            const badges = [];
            if (project.slug === activeSlug) {
                badges.push('Verbunden');
            } else if (project.linked) {
                badges.push('Bridge bereit');
            } else {
                badges.push('Ordner');
            }
            if (project.hasScenes) {
                badges.push(project.scenesFile);
            }
            if (project.hasEntryModule) {
                badges.push(project.entryModule);
            }
            sub.textContent = `${project.slug} · ${badges.join(' · ')}`;
            meta.append(title, sub);

            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = project.slug === activeSlug
                ? 'editor-bridge-dialog__btn editor-bridge-dialog__btn--secondary'
                : 'editor-bridge-dialog__btn editor-bridge-dialog__btn--primary';
            btn.textContent = project.slug === activeSlug ? 'Neu laden' : 'Verbinden & öffnen';
            btn.addEventListener('click', () => {
                void this.connectSlug(project.slug, btn);
            });

            li.append(meta, btn);
            this.listEl.append(li);
        }
    }

    /**
     * Connects to a chosen project folder and closes the modal upon success.
     * @param {string} slug Folder slug.
     * @param {HTMLButtonElement | null} [button=null] Trigger button disabled while connecting.
     * @param {string} [createName=''] Optional display name for newly created folders.
     */
    async connectSlug(slug, button = null, createName = '') {
        if (button) {
            button.disabled = true;
        }
        this.showStatus(`Verbinde mit „${slug}“…`, 'info');
        try {
            await this.onConnect?.(slug, createName ? {createName} : {});
            this.syncActiveBanner();
            this.close();
        } catch (error) {
            this.showStatus(error instanceof Error ? error.message : 'Verbindung fehlgeschlagen.', 'error');
        } finally {
            if (button) {
                button.disabled = false;
            }
        }
    }

    /**
     * Handles submitting the "Neues Bridge-Projekt anlegen" form.
     */
    async handleCreate() {
        const rawSlug = (this.newSlugInput?.value || '').trim();
        const slug = rawSlug.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
        if (!slug) {
            this.showStatus('Bitte einen gültigen Ordnernamen eingeben (z. B. nova-celestial).', 'error');
            return;
        }
        const displayName = (this.newNameInput?.value || '').trim() || slug;
        await this.connectSlug(slug, this.createSubmit, displayName);
        if (this.newSlugInput) {
            this.newSlugInput.value = '';
        }
        if (this.newNameInput) {
            this.newNameInput.value = '';
        }
    }

    /**
     * Shows a status banner inside the modal.
     * @param {string} message Status text.
     * @param {'info' | 'error'} [tone='info'] Visual style.
     */
    showStatus(message, tone = 'info') {
        if (!this.statusBox) {
            return;
        }
        this.statusBox.hidden = false;
        this.statusBox.dataset.tone = tone;
        this.statusBox.textContent = message;
    }

    /**
     * Hides the status banner.
     */
    hideStatus() {
        if (this.statusBox) {
            this.statusBox.hidden = true;
            this.statusBox.textContent = '';
        }
    }

}
