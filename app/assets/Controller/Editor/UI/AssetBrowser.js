/**
 * Controls the non-modal Modeling Asset Browser dialog, category filtering, search, and tile selection.
 */
export class AssetBrowser {
    activeCategory = 'all';
    searchQuery = '';
    /** @type {string | null} */
    selectedAssetId = null;
    /** @type {string | null} */
    loadingAssetId = null;

    /**
     * @param {object} options DOM elements, catalog service, and selection callback.
     * @param {HTMLDialogElement | null} options.dialog Non-modal dialog root element.
     * @param {HTMLButtonElement | null} options.toggleButton Sidebar rail toggle button.
     * @param {import('../Assets/AssetCatalog.js').AssetCatalog} options.catalog Global asset catalog instance.
     * @param {(asset: import('../Assets/AssetCatalog.js').AssetEntry) => Promise<void> | void} options.onSelectAsset
     * Invoked when the user clicks an asset tile to place it.
     * @param {AbortSignal} options.signal Removes DOM listeners when the editor closes.
     */
    constructor({dialog, toggleButton, catalog, onSelectAsset, signal}) {
        this.dialog = dialog;
        this.toggleButton = toggleButton;
        this.catalog = catalog;
        this.onSelectAsset = onSelectAsset;
        this.signal = signal;

        if (!dialog) {
            return;
        }

        this.searchInput = dialog.querySelector('[data-asset-browser-search]');
        this.closeButton = dialog.querySelector('[data-asset-browser-close]');
        this.categoriesList = dialog.querySelector('[data-asset-browser-categories]');
        this.grid = dialog.querySelector('[data-asset-browser-grid]');
        this.status = dialog.querySelector('[data-asset-browser-status]');
        this.categoryTemplate = dialog.querySelector('[data-asset-browser-category-template]');
        this.tileTemplate = dialog.querySelector('[data-asset-browser-tile-template]');

        this.toggleButton?.addEventListener('click', () => this.toggle(), {signal});
        this.closeButton?.addEventListener('click', () => this.close(true), {signal});
        this.searchInput?.addEventListener('input', () => {
            this.searchQuery = this.searchInput.value;
            this.renderGrid();
        }, {signal});
        this.categoriesList?.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-asset-category]');
            if (!button) {
                return;
            }
            this.setCategory(button.dataset.assetCategory);
        }, {signal});
        this.grid?.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-asset-id]');
            if (!button) {
                return;
            }
            const asset = this.catalog.getAsset(button.dataset.assetId);
            if (asset) {
                void this.selectTile(asset);
            }
        }, {signal});
        dialog.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.selectedAssetId === null) {
                event.stopPropagation();
                this.close(true);
            }
        }, {signal});
        signal?.addEventListener('abort', () => this.close(), {once: true});
    }

    /**
     * Returns whether the Asset Browser dialog is currently open.
     * @returns {boolean}
     */
    get isOpen() {
        return Boolean(this.dialog?.open);
    }

    /**
     * Toggles the Asset Browser open or closed.
     */
    toggle() {
        if (this.isOpen) {
            this.close();
        } else {
            this.open();
        }
    }

    /**
     * Opens the Asset Browser as a non-modal dialog and loads the catalog on first use.
     */
    open() {
        if (!this.dialog) {
            return;
        }
        if (!this.dialog.open) {
            this.dialog.show();
        }
        this.toggleButton?.setAttribute('aria-pressed', 'true');
        void this.ensureCatalogLoaded();
    }

    /**
     * Closes the Asset Browser dialog and updates the sidebar toggle button state.
     * @param {boolean} [restoreFocus=false] Whether to return focus to the sidebar toggle button.
     */
    close(restoreFocus = false) {
        if (this.dialog?.open) {
            this.dialog.close();
        }
        this.toggleButton?.setAttribute('aria-pressed', 'false');
        if (restoreFocus) {
            this.toggleButton?.focus();
        }
    }

    /**
     * Updates the active category filter and refreshes the UI.
     * @param {string} categoryId Category identifier or 'all'.
     */
    setCategory(categoryId) {
        this.activeCategory = categoryId || 'all';
        this.renderCategories();
        this.renderGrid();
    }

    /**
     * Highlights the tile currently armed for placement in the viewport.
     * @param {string | null} assetId Active asset identifier or null when idle.
     */
    setSelectedAsset(assetId) {
        this.selectedAssetId = assetId ?? null;
        this.syncTileStates();
    }

    /**
     * Marks a tile as busy while its GLB model is being fetched on demand.
     * @param {string | null} assetId Loading asset identifier or null when idle.
     */
    setLoadingAsset(assetId) {
        this.loadingAssetId = assetId ?? null;
        this.syncTileStates();
    }

    /**
     * Ensures the global asset catalog is loaded before rendering categories and tiles.
     * @returns {Promise<void>}
     */
    async ensureCatalogLoaded() {
        if (this.catalog.loaded) {
            this.renderCategories();
            this.renderGrid();
            return;
        }

        this.showStatus('Asset-Katalog wird geladen …');
        try {
            await this.catalog.load(this.signal);
            if (this.signal?.aborted) {
                return;
            }
            this.renderCategories();
            this.renderGrid();
        } catch (error) {
            if (!this.signal?.aborted) {
                this.showStatus(error.message || 'Asset-Katalog konnte nicht geladen werden.');
            }
        }
    }

    /**
     * Renders the left-hand category filter list with per-category asset counts.
     */
    renderCategories() {
        if (!this.categoriesList || !this.categoryTemplate) {
            return;
        }
        const counts = this.catalog.countByCategory();
        const entries = [
            {id: 'all', label: 'Alle', count: this.catalog.getAssets().length},
            ...this.catalog.getCategories().map((category) => ({
                id: category.id,
                label: category.label,
                count: counts.get(category.id) ?? 0
            }))
        ];

        const items = entries.map(({id, label, count}) => {
            const item = this.categoryTemplate.content.firstElementChild.cloneNode(true);
            const button = item.querySelector('[data-asset-category]');
            button.dataset.assetCategory = id;
            button.setAttribute('aria-pressed', String(this.activeCategory === id));
            button.querySelector('.editor-asset-browser__category-label').textContent = label;
            button.querySelector('.editor-asset-browser__category-count').textContent = String(count);
            return item;
        });
        this.categoriesList.replaceChildren(...items);
    }

    /**
     * Renders the filtered asset tiles into the right-hand scrollable grid.
     */
    renderGrid() {
        if (!this.grid || !this.tileTemplate) {
            return;
        }
        const assets = this.catalog.filter({
            category: this.activeCategory,
            query: this.searchQuery
        });

        if (assets.length === 0) {
            this.grid.replaceChildren();
            this.showStatus('Keine passenden Assets gefunden.');
            return;
        }

        this.hideStatus();
        const tiles = assets.map((asset) => {
            const item = this.tileTemplate.content.firstElementChild.cloneNode(true);
            const button = item.querySelector('[data-asset-id]');
            button.dataset.assetId = asset.id;
            button.title = asset.label;
            button.setAttribute('aria-pressed', String(this.selectedAssetId === asset.id));
            button.setAttribute('aria-busy', String(this.loadingAssetId === asset.id));

            const icon = button.querySelector('.editor-asset-browser__tile-icon i');
            icon.className = asset.icon;
            button.querySelector('.editor-asset-browser__tile-label').textContent = asset.label;
            return item;
        });
        this.grid.replaceChildren(...tiles);
    }

    /**
     * Synchronizes active and loading ARIA states on currently rendered tiles.
     */
    syncTileStates() {
        if (!this.grid) {
            return;
        }
        for (const button of this.grid.querySelectorAll('button[data-asset-id]')) {
            const {assetId} = button.dataset;
            button.setAttribute('aria-pressed', String(this.selectedAssetId === assetId));
            button.setAttribute('aria-busy', String(this.loadingAssetId === assetId));
        }
    }

    /**
     * Triggers lazy model loading and starts placement for the clicked asset tile.
     * @param {import('../Assets/AssetCatalog.js').AssetEntry} asset Selected catalog asset.
     * @returns {Promise<void>}
     */
    async selectTile(asset) {
        this.setLoadingAsset(asset.id);
        try {
            await this.onSelectAsset?.(asset);
        } catch (error) {
            if (!this.signal?.aborted) {
                this.showStatus(error.message || `Asset „${asset.label}“ konnte nicht geladen werden.`);
            }
        } finally {
            if (this.loadingAssetId === asset.id) {
                this.setLoadingAsset(null);
            }
        }
    }

    /**
     * Displays an inline status or error message inside the asset grid area.
     * @param {string} message Status message text.
     */
    showStatus(message) {
        if (!this.status) {
            return;
        }
        this.status.textContent = message;
        this.status.hidden = false;
    }

    /**
     * Hides the inline status message.
     */
    hideStatus() {
        if (!this.status) {
            return;
        }
        this.status.textContent = '';
        this.status.hidden = true;
    }
}
