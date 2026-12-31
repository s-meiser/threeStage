/**
 * Controls the non-modal dark digital QWERTZ keyboard overlay opened from Hilfe -> Tastaturbefehle,
 * highlighting assigned editor shortcuts and mirroring physical key presses live.
 */
export class KeyboardOverlay {
    static DEFAULT_HINT = 'Taste anklicken, überfahren oder auf deiner Tastatur drücken.';

    /**
     * Five-row German QWERTZ keyboard layout where every row sums to 60 grid columns (15.0u).
     * `span` is key width in quarter-units (4 = 1.0u, 5 = 1.25u, 6 = 1.5u, 7 = 1.75u, 28 = 7.0u).
     */
    static ROWS = [
        [
            {code: 'Escape', label: 'Esc', span: 5, badge: 'Abbr.', combo: 'Esc', description: 'Drag abbrechen, Platzieren beenden sowie Menüs & Dialoge schließen'},
            {code: 'Digit1', label: '1', span: 4},
            {code: 'Digit2', label: '2', span: 4},
            {code: 'Digit3', label: '3', span: 4},
            {code: 'Digit4', label: '4', span: 4},
            {code: 'Digit5', label: '5', span: 4},
            {code: 'Digit6', label: '6', span: 4},
            {code: 'Digit7', label: '7', span: 4},
            {code: 'Digit8', label: '8', span: 4},
            {code: 'Digit9', label: '9', span: 4},
            {code: 'Digit0', label: '0', span: 4},
            {code: 'Minus', label: 'ß', span: 4},
            {code: 'Equal', label: '´', span: 4},
            {code: 'Backspace', label: '⌫', span: 7}
        ],
        [
            {code: 'Tab', label: 'Tab', span: 6},
            {code: 'KeyQ', label: 'Q', span: 4, badge: 'Vor', combo: 'Q', description: 'Kamera entlang der Blickrichtung vorwärts bewegen'},
            {code: 'KeyW', label: 'W', span: 4, badge: 'Hoch', combo: 'W', description: 'Kamera nach oben bewegen (Y-Achse)'},
            {code: 'KeyE', label: 'E', span: 4, badge: 'Zur.', combo: 'E', description: 'Kamera entlang der Blickrichtung rückwärts bewegen'},
            {code: 'KeyR', label: 'R', span: 4},
            {code: 'KeyT', label: 'T', span: 4},
            {code: 'KeyY', label: 'Z', span: 4, badge: 'Undo', combo: 'Strg + Z', description: 'Letzte Änderung rückgängig machen (Strg+⇧+Z: Wiederholen)'},
            {code: 'KeyU', label: 'U', span: 4},
            {code: 'KeyI', label: 'I', span: 4},
            {code: 'KeyO', label: 'O', span: 4},
            {code: 'KeyP', label: 'P', span: 4},
            {code: 'BracketLeft', label: 'Ü', span: 4},
            {code: 'BracketRight', label: '+', span: 4},
            {code: 'Enter', label: '⏎', span: 6, badge: 'OK', combo: 'Enter', description: 'Eingaben in Kamera- & Eigenschaftsfeldern bestätigen'}
        ],
        [
            {code: 'CapsLock', label: 'Caps', span: 7},
            {code: 'KeyA', label: 'A', span: 4, badge: 'Links', combo: 'A', description: 'Kamera nach links bewegen'},
            {code: 'KeyS', label: 'S', span: 4, badge: 'Runter', combo: 'S', description: 'Kamera nach unten bewegen (Y-Achse)'},
            {code: 'KeyD', label: 'D', span: 4, badge: 'Rechts', combo: 'D', description: 'Kamera nach rechts bewegen'},
            {code: 'KeyF', label: 'F', span: 4},
            {code: 'KeyG', label: 'G', span: 4},
            {code: 'KeyH', label: 'H', span: 4, badge: 'Hand', combo: 'H', description: 'Hand-Werkzeug aktivieren (Kamera drehen/verschieben ohne Objekte zu greifen)'},
            {code: 'KeyJ', label: 'J', span: 4},
            {code: 'KeyK', label: 'K', span: 4},
            {code: 'KeyL', label: 'L', span: 4},
            {code: 'Semicolon', label: 'Ö', span: 4},
            {code: 'Quote', label: 'Ä', span: 4},
            {code: 'Backslash', label: '#', span: 4},
            {code: 'Delete', label: 'Entf', span: 5}
        ],
        [
            {code: 'ShiftLeft', label: '⇧', span: 5, badge: 'Pinsel', combo: '⇧ + Rechtsklick / Strg + ⇧ + Z', description: 'Pinselgröße (←/→) & Härte (↑/↓) plattformübergreifend anpassen (Linux-sicher) · Modifikator für Redo'},
            {code: 'IntlBackslash', label: '<', span: 4},
            {code: 'KeyZ', label: 'Y', span: 4, badge: 'Redo', combo: 'Strg + Y', description: 'Rückgängig gemachte Änderung wiederholen (Redo)'},
            {code: 'KeyX', label: 'X', span: 4},
            {code: 'KeyC', label: 'C', span: 4},
            {code: 'KeyV', label: 'V', span: 4, badge: 'Pfeil', combo: 'V', description: 'Auswahl-Werkzeug (Pfeil) im Modeling-Workspace aktivieren'},
            {code: 'KeyB', label: 'B', span: 4, badge: 'Pinsel', combo: 'B', description: 'Boden-Pinsel (Terrain-Texturen malen) im Modeling-Workspace aktivieren'},
            {code: 'KeyN', label: 'N', span: 4},
            {code: 'KeyM', label: 'M', span: 4},
            {code: 'Comma', label: ',', span: 4},
            {code: 'Period', label: '.', span: 4},
            {code: 'Slash', label: '-', span: 4},
            {code: 'ShiftRight', label: '⇧', span: 11, badge: 'Pinsel', combo: '⇧ + Rechtsklick / Strg + ⇧ + Z', description: 'Pinselgröße (←/→) & Härte (↑/↓) plattformübergreifend anpassen (Linux-sicher) · Modifikator für Redo'}
        ],
        [
            {code: 'ControlLeft', label: 'Strg', span: 6, badge: 'Mod', combo: 'Strg + Z / Y', description: 'Kombiniert mit Z (Rückgängig) oder Y (Wiederholen)'},
            {code: 'MetaLeft', label: '❖', span: 5},
            {code: 'AltLeft', label: 'Alt', span: 5, badge: 'Pinsel', combo: 'Shift / Alt + Rechtsklick ziehen', description: 'Pinselgröße (←/→) und Härte/Weichheit (↑/↓) stufenlos anpassen (unter Linux bevorzugt Shift + Rechtsklick)'},
            {code: 'Space', label: 'Leertaste', span: 28, badge: 'Halten: Hand-Werkzeug', combo: 'Leertaste (halten)', description: 'Temporäres Hand-Werkzeug: Linksklick dreht & Rechtsklick verschiebt die Kamera ohne Objekte zu greifen'},
            {code: 'AltRight', label: 'AltGr', span: 5},
            {code: 'ContextMenu', label: '▤', span: 5},
            {code: 'ControlRight', label: 'Strg', span: 6, badge: 'Mod', combo: 'Strg + Z / Y', description: 'Kombiniert mit Z (Rückgängig) oder Y (Wiederholen)'}
        ]
    ];

    /**
     * @param {object} options Dialog element and lifecycle signal.
     * @param {HTMLDialogElement | null} options.dialog Non-modal dialog root.
     * @param {AbortSignal} options.signal Cleans up DOM listeners when the editor closes.
     */
    constructor({dialog, signal}) {
        this.dialog = dialog;
        /** @type {Map<string, {button: HTMLButtonElement, spec: object}>} */
        this.keysByCode = new Map();
        /** @type {string | null} */
        this.selectedCode = null;

        if (!dialog) {
            return;
        }

        this.board = dialog.querySelector('[data-keyboard-board]');
        this.detailKeys = dialog.querySelector('[data-keyboard-detail-keys]');
        this.detailText = dialog.querySelector('[data-keyboard-detail-text]');
        this.closeButton = dialog.querySelector('[data-keyboard-close]');

        this.renderBoard();

        this.closeButton?.addEventListener('click', () => this.close(), {signal});
        this.board?.addEventListener('click', (event) => {
            const button = event.target.closest('button[data-key-code]');
            if (button) {
                this.selectKey(button.dataset.keyCode);
            }
        }, {signal});
        this.board?.addEventListener('pointerover', (event) => {
            const button = event.target.closest('button[data-key-code]');
            if (button) {
                this.showDetail(this.keysByCode.get(button.dataset.keyCode)?.spec ?? null);
            }
        }, {signal});
        this.board?.addEventListener('pointerleave', () => {
            this.showDetail(this.selectedCode ? this.keysByCode.get(this.selectedCode)?.spec ?? null : null);
        }, {signal});

        window.addEventListener('keydown', this.onKeyDown, {signal});
        window.addEventListener('keyup', this.onKeyUp, {signal});
        window.addEventListener('blur', this.clearPressed, {signal});
        signal?.addEventListener('abort', () => this.close(), {once: true});
    }

    /**
     * Returns whether the digital keyboard dialog is currently open.
     * @returns {boolean}
     */
    get isOpen() {
        return Boolean(this.dialog?.open);
    }

    /**
     * Builds the 5-row German QWERTZ key grid inside the overlay.
     */
    renderBoard() {
        if (!this.board) {
            return;
        }
        this.keysByCode.clear();
        const rows = KeyboardOverlay.ROWS.map((rowSpecs) => {
            const row = document.createElement('div');
            row.className = 'editor-keyboard-overlay__row';
            for (const spec of rowSpecs) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'editor-keyboard-overlay__key';
                button.style.gridColumn = `span ${spec.span}`;
                button.dataset.keyCode = spec.code;
                button.setAttribute('aria-pressed', 'false');
                if (spec.combo) {
                    button.dataset.keyMapped = 'true';
                    button.title = `${spec.combo}: ${spec.description}`;
                }

                const cap = document.createElement('span');
                cap.className = 'editor-keyboard-overlay__cap';
                cap.textContent = spec.label;
                button.append(cap);

                if (spec.badge) {
                    const badge = document.createElement('span');
                    badge.className = 'editor-keyboard-overlay__badge';
                    badge.textContent = spec.badge;
                    button.append(badge);
                }

                this.keysByCode.set(spec.code, {button, spec});
                row.append(button);
            }
            return row;
        });
        this.board.replaceChildren(...rows);
    }

    /**
     * Opens the non-modal keyboard overlay and resets pressed states.
     */
    open() {
        if (!this.dialog) {
            return;
        }
        this.clearPressed();
        if (!this.dialog.open) {
            this.dialog.show();
        }
        this.selectKey('Space');
    }

    /**
     * Closes the keyboard overlay and clears active highlights.
     */
    close() {
        this.clearPressed();
        if (this.dialog?.open) {
            this.dialog.close();
        }
    }

    /**
     * Toggles the keyboard overlay open or closed.
     */
    toggle() {
        if (this.isOpen) {
            this.close();
        } else {
            this.open();
        }
    }

    /**
     * Marks a key as selected and displays its shortcut details in the header bar.
     * @param {string | null} code Physical KeyboardEvent.code value.
     */
    selectKey(code) {
        if (this.selectedCode) {
            this.keysByCode.get(this.selectedCode)?.button.setAttribute('aria-pressed', 'false');
        }
        this.selectedCode = code && this.keysByCode.has(code) ? code : null;
        if (this.selectedCode) {
            const entry = this.keysByCode.get(this.selectedCode);
            entry.button.setAttribute('aria-pressed', 'true');
            this.showDetail(entry.spec);
        } else {
            this.showDetail(null);
        }
    }

    /**
     * Updates the header detail strip for the hovered, clicked, or physically pressed key.
     * @param {object | null} spec Key descriptor.
     */
    showDetail(spec) {
        if (!this.detailKeys || !this.detailText) {
            return;
        }
        if (!spec) {
            this.detailKeys.hidden = true;
            this.detailText.textContent = KeyboardOverlay.DEFAULT_HINT;
            return;
        }
        this.detailKeys.textContent = spec.combo ?? spec.label;
        this.detailKeys.hidden = false;
        this.detailText.textContent = spec.description ?? 'Derzeit keine Funktion belegt.';
    }

    /**
     * Mirrors physical key presses onto the digital keyboard while open and closes on Escape.
     * @param {KeyboardEvent} event Window keydown event.
     */
    onKeyDown = (event) => {
        if (!this.isOpen) {
            return;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            this.close();
            return;
        }
        const entry = this.keysByCode.get(event.code);
        if (entry) {
            entry.button.dataset.keyPressed = 'true';
            this.showDetail(entry.spec);
        }
    };

    /**
     * Clears physical press highlight when the key is released.
     * @param {KeyboardEvent} event Window keyup event.
     */
    onKeyUp = (event) => {
        const entry = this.keysByCode.get(event.code);
        if (entry) {
            delete entry.button.dataset.keyPressed;
        }
    };

    /**
     * Clears all physical press highlights (e.g. on blur or close).
     */
    clearPressed = () => {
        for (const {button} of this.keysByCode.values()) {
            delete button.dataset.keyPressed;
        }
    };

}
