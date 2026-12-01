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
     * Runs an action and announces its result or error.
     * @param {HTMLElement} trigger Element that names the action.
     * @returns {Promise<void>}
     */
    async run(trigger) {
        const action = trigger.dataset.editorAction;
        if (!Object.hasOwn(this.actions, action)) {
            return;
        }

        this.status.textContent = '';
        try {
            const message = await this.actions[action](trigger);
            if (message && !this.signal.aborted) {
                this.status.textContent = message;
            }
        } catch (error) {
            if (!this.signal.aborted) {
                this.status.textContent = error.message;
            }
        }
    }
}
