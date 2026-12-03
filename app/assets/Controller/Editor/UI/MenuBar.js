import {STATUS_HIDE_DELAY_MS} from '../Data/Constants.js';

/** Dispatches actions from the menus rendered by Twig. */
export class MenuBar {
    /**
     * @param {HTMLElement} element Root of the menu bar.
     * @param {Object<string, (trigger: HTMLElement) => string | void | Promise<string | void>>} actions
     * Handlers keyed by the action names in Twig.
     * @param {AbortSignal} signal Removes listeners when the editor closes.
     */
    constructor(element, actions, signal) {
        this.actions = actions;
        this.signal = signal;
        this.menus = [...element.querySelectorAll('.editor-menu-bar__menu')];
        this.status = element.querySelector('[data-editor-status]');
        this.statusTimer = null;

        signal?.addEventListener('abort', () => this.clearStatus(), {once: true});

        element.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-editor-action]');
            if (button) {
                this.closeMenus(true);
                void this.run(button);
            }
        }, {signal});
        element.addEventListener('change', (event) => {
            if (event.target.matches('input[data-editor-action]')) {
                void this.run(event.target);
            }
        }, {signal});
        element.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.closeMenus(true)) {
                event.preventDefault();
            }
        }, {signal});
        document.addEventListener('pointerdown', (event) => {
            if (!element.contains(event.target)) {
                this.closeMenus();
            }
        }, {signal});
    }

    /**
     * Closes open menus and optionally returns focus to their summary.
     * @param {boolean} [restoreFocus=false] Whether to move focus back to the menu.
     * @returns {boolean} Whether any menu was closed.
     */
    closeMenus(restoreFocus = false) {
        const menu = this.menus.find((item) => item.open);
        if (!menu) {
            return false;
        }

        menu.open = false;
        for (const submenu of menu.querySelectorAll('.editor-menu-bar__submenu[open]')) {
            submenu.open = false;
        }
        if (restoreFocus) {
            menu.querySelector('summary').focus();
        }
        return true;
    }

    /**
     * Displays a status message and hides it automatically after 5 seconds.
     * @param {string} message Status text to show.
     */
    showStatus(message) {
        this.clearStatus();
        if (!this.status || !message) {
            return;
        }
        this.status.textContent = message;
        this.statusTimer = setTimeout(() => this.clearStatus(), STATUS_HIDE_DELAY_MS);
    }

    /**
     * Clears the current status message and cancels any pending hide timer.
     */
    clearStatus() {
        if (this.statusTimer !== null) {
            clearTimeout(this.statusTimer);
            this.statusTimer = null;
        }
        if (this.status) {
            this.status.textContent = '';
        }
    }

    /**
     * Runs an action and announces its result or error.
     * @param {HTMLElement} trigger Element that names the action.
     * @returns {Promise<void>}
     */
    async run(trigger) {
        const action = trigger.dataset.editorAction;
        if (!Object.hasOwn(this.actions, action)) {
            return;
        }

        this.clearStatus();
        try {
            const message = await this.actions[action](trigger);
            if (message && !this.signal.aborted) {
                this.showStatus(message);
            }
        } catch (error) {
            if (!this.signal.aborted) {
                this.showStatus(error.message);
            }
        }
    }
}
