/**
 * Lightweight, self-contained HTML/CSS game HUD overlay mounted over any ThreeStage 3D viewport.
 * Exposed to user scripts as `ctx.ui` (works identically in the Editor Scripting test-run,
 * inline Runtime-Player, `/player`, Offline-PWA, and native Android APK builds).
 */
export class ScriptHudOverlay {

    /**
     * @param {HTMLElement} host Viewport or player container element.
     */
    constructor(host) {
        this.host = host;
        /** @type {Map<string, HTMLElement>} */
        this.widgets = new Map();
        /** @type {Set<number>} */
        this.timers = new Set();
        this.idCounter = 0;

        this.root = document.createElement('div');
        this.root.className = 'threestage-hud';
        this.root.dataset.threestageHud = 'true';
        this.root.setAttribute('aria-live', 'polite');

        this.styleEl = document.createElement('style');
        this.styleEl.textContent = ScriptHudOverlay.buildStyles();
        this.root.append(this.styleEl);

        this.toastStack = document.createElement('div');
        this.toastStack.className = 'threestage-hud__toasts';
        this.root.append(this.toastStack);

        if (getComputedStyle(this.host).position === 'static') {
            this.host.style.position = 'relative';
        }
        this.host.append(this.root);
    }

    /**
     * Returns self-contained scoped CSS so HUD widgets render cleanly inside standalone APKs and
     * external embeds without requiring the Editor stylesheet.
     * @returns {string}
     */
    static buildStyles() {
        return `
.threestage-hud{position:absolute;inset:0;pointer-events:none;z-index:16;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:13px;color:#edf2f7;overflow:hidden}
.threestage-hud *{box-sizing:border-box}
.threestage-hud__bar{position:absolute;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:6px;flex-wrap:wrap;max-width:calc(100% - 24px);padding:6px 10px;border-radius:12px;border:1px solid rgba(142,216,245,.28);background:rgba(14,19,27,.82);backdrop-filter:blur(10px);box-shadow:0 8px 24px rgba(0,0,0,.38);pointer-events:auto}
.threestage-hud__bar--top{top:calc(12px + env(safe-area-inset-top,0px))}
.threestage-hud__bar--bottom{bottom:calc(14px + env(safe-area-inset-bottom,0px))}
.threestage-hud__bar-item{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);color:#edf2f7;font:inherit;font-weight:500;line-height:1.2}
.threestage-hud__bar-item--button{cursor:pointer;transition:background .15s ease,border-color .15s ease}
.threestage-hud__bar-item--button:hover{background:rgba(142,216,245,.18);border-color:rgba(142,216,245,.45)}
.threestage-hud__bar-item--primary{background:rgba(142,216,245,.2);border-color:rgba(142,216,245,.55);color:#bfefff;font-weight:600}
.threestage-hud__bar-item--accent{background:transparent;border-color:transparent;color:#8ed8f5;font-weight:700;letter-spacing:.02em}
.threestage-hud__bar-item--danger{background:rgba(239,108,108,.18);border-color:rgba(239,108,108,.5);color:#ffb4b4}
.threestage-hud__bar-value{color:#8ed8f5;font-weight:700;font-variant-numeric:tabular-nums}
.threestage-hud__btn{position:absolute;display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:10px;border:1px solid rgba(142,216,245,.35);background:rgba(14,19,27,.84);backdrop-filter:blur(8px);color:#edf2f7;font:inherit;font-weight:600;cursor:pointer;pointer-events:auto;box-shadow:0 6px 20px rgba(0,0,0,.35);transition:transform .12s ease,background .15s ease}
.threestage-hud__btn:hover{background:rgba(25,36,52,.92);border-color:rgba(142,216,245,.65)}
.threestage-hud__btn:active{transform:scale(.97)}
.threestage-hud__btn--primary{background:rgba(142,216,245,.24);border-color:rgba(142,216,245,.65);color:#dff6ff}
.threestage-hud__btn--danger{background:rgba(239,108,108,.22);border-color:rgba(239,108,108,.6);color:#ffd2d2}
.threestage-hud__pos--top-left{top:calc(12px + env(safe-area-inset-top,0px));left:calc(12px + env(safe-area-inset-left,0px))}
.threestage-hud__pos--top-right{top:calc(12px + env(safe-area-inset-top,0px));right:calc(12px + env(safe-area-inset-right,0px))}
.threestage-hud__pos--bottom-left{bottom:calc(14px + env(safe-area-inset-bottom,0px));left:calc(12px + env(safe-area-inset-left,0px))}
.threestage-hud__pos--bottom-right{bottom:calc(14px + env(safe-area-inset-bottom,0px));right:calc(12px + env(safe-area-inset-right,0px))}
.threestage-hud__pos--bottom-center{bottom:calc(14px + env(safe-area-inset-bottom,0px));left:50%;transform:translateX(-50%)}
.threestage-hud__card{position:absolute;width:min(310px,calc(100% - 24px));padding:12px 14px;border-radius:12px;border:1px solid rgba(142,216,245,.32);background:rgba(14,19,27,.88);backdrop-filter:blur(12px);box-shadow:0 12px 32px rgba(0,0,0,.46);pointer-events:auto}
.threestage-hud__card--right{top:calc(62px + env(safe-area-inset-top,0px));right:calc(14px + env(safe-area-inset-right,0px))}
.threestage-hud__card--left{top:calc(62px + env(safe-area-inset-top,0px));left:calc(14px + env(safe-area-inset-left,0px))}
.threestage-hud__card--center{top:50%;left:50%;transform:translate(-50%,-50%)}
.threestage-hud__card--bottom{bottom:calc(68px + env(safe-area-inset-bottom,0px));left:50%;transform:translateX(-50%)}
.threestage-hud__card-header{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:8px}
.threestage-hud__card-title{margin:0;font-size:14px;font-weight:700;color:#fff}
.threestage-hud__card-subtitle{margin:2px 0 0;font-size:11.5px;color:#93a4b8}
.threestage-hud__card-close{border:0;background:transparent;color:#9aa8b8;font-size:16px;line-height:1;padding:2px 4px;cursor:pointer;border-radius:4px}
.threestage-hud__card-close:hover{background:rgba(255,255,255,.1);color:#fff}
.threestage-hud__card-body{margin:0 0 8px;color:#cfd9e4;line-height:1.45}
.threestage-hud__card-rows{display:grid;gap:5px;margin-bottom:8px}
.threestage-hud__card-row{display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,.07);font-size:12px}
.threestage-hud__card-row span{color:#96a6b8}
.threestage-hud__card-row strong{color:#edf2f7;font-variant-numeric:tabular-nums}
.threestage-hud__card-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.threestage-hud__card-action{padding:6px 10px;border-radius:7px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#edf2f7;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.threestage-hud__card-action--primary{background:rgba(142,216,245,.22);border-color:rgba(142,216,245,.55);color:#cfefff}
.threestage-hud__toasts{position:absolute;top:calc(58px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;max-width:calc(100% - 24px);pointer-events:none}
.threestage-hud__toast{padding:7px 13px;border-radius:999px;border:1px solid rgba(142,216,245,.4);background:rgba(14,19,27,.88);backdrop-filter:blur(8px);color:#edf2f7;font-size:12.5px;font-weight:500;box-shadow:0 6px 20px rgba(0,0,0,.38)}
.threestage-hud__toast--warn{border-color:rgba(255,189,102,.55);color:#ffe0b2}
.threestage-hud__toast--error{border-color:rgba(239,108,108,.6);color:#ffc5c5}
.threestage-hud__custom{position:absolute;pointer-events:auto}
`;
    }

    /**
     * Generates a unique widget ID when none is supplied by user code.
     * @param {string} prefix Prefix label.
     * @returns {string}
     */
    nextId(prefix) {
        return `${prefix}-${++this.idCounter}`;
    }

    /**
     * Registers (or replaces) a widget element under its stable ID.
     * @param {string} id Widget identifier.
     * @param {HTMLElement} element Mounted element.
     */
    registerWidget(id, element) {
        const previous = this.widgets.get(id);
        if (previous) {
            previous.remove();
        }
        this.widgets.set(id, element);
        this.root.append(element);
    }

    /**
     * Builds the public `ctx.ui` API facade bound to this HUD overlay.
     * @returns {object}
     */
    createApi() {
        return {
            clear: () => this.clear(),
            remove: (id) => this.remove(id),
            toast: (text, options) => this.toast(text, options),
            bar: (options) => this.bar(options),
            button: (options) => this.button(options),
            card: (options) => this.card(options),
            mount: (id, element, options) => this.mount(id, element, options)
        };
    }

    /**
     * Shows a transient notification pill above the 3D canvas.
     * @param {string} text Message text.
     * @param {{durationMs?: number, tone?: 'info' | 'warn' | 'error'}} [options] Toast options.
     */
    toast(text, options = {}) {
        const toast = document.createElement('div');
        const tone = options.tone === 'warn' || options.tone === 'error' ? options.tone : 'info';
        toast.className = tone === 'info'
            ? 'threestage-hud__toast'
            : `threestage-hud__toast threestage-hud__toast--${tone}`;
        toast.textContent = String(text ?? '');
        this.toastStack.append(toast);

        const duration = Math.max(800, Math.min(15000, Number(options.durationMs) || 3200));
        const timerId = window.setTimeout(() => {
            this.timers.delete(timerId);
            toast.remove();
        }, duration);
        this.timers.add(timerId);
    }

    /**
     * Creates or updates a top or bottom HUD bar containing resource readouts and action buttons.
     * @param {object} [options] Bar configuration (`id`, `position`, `items`).
     * @returns {{id: string, setValue: (itemId: string, value: string) => void, remove: () => void}}
     */
    bar(options = {}) {
        const id = options.id || this.nextId('bar');
        const position = options.position === 'top' ? 'top' : 'bottom';
        const barEl = document.createElement('div');
        barEl.className = `threestage-hud__bar threestage-hud__bar--${position}`;

        /** @type {Map<string, HTMLElement>} */
        const valueNodes = new Map();
        const items = Array.isArray(options.items) ? options.items : [];
        for (const item of items) {
            if (!item || typeof item !== 'object') {
                continue;
            }
            const isButton = typeof item.onClick === 'function';
            const el = document.createElement(isButton ? 'button' : 'div');
            if (isButton) {
                el.type = 'button';
                el.addEventListener('click', (event) => {
                    event.stopPropagation();
                    item.onClick(event);
                });
            }
            el.className = 'threestage-hud__bar-item';
            if (isButton) {
                el.classList.add('threestage-hud__bar-item--button');
            }
            if (item.variant === 'primary' || item.variant === 'accent' || item.variant === 'danger') {
                el.classList.add(`threestage-hud__bar-item--${item.variant}`);
            }

            const labelSpan = document.createElement('span');
            labelSpan.textContent = String(item.label ?? '');
            el.append(labelSpan);

            if (item.value !== undefined && item.value !== null) {
                const valueSpan = document.createElement('span');
                valueSpan.className = 'threestage-hud__bar-value';
                valueSpan.textContent = String(item.value);
                el.append(valueSpan);
                if (item.id) {
                    valueNodes.set(String(item.id), valueSpan);
                }
            }
            barEl.append(el);
        }

        this.registerWidget(id, barEl);
        return {
            id,
            setValue: (itemId, nextValue) => {
                const target = valueNodes.get(String(itemId));
                if (target) {
                    target.textContent = String(nextValue ?? '');
                }
            },
            remove: () => this.remove(id)
        };
    }

    /**
     * Creates or replaces a floating action button over the 3D canvas.
     * @param {object} [options] Button configuration (`id`, `label`, `position`, `variant`, `onClick`).
     * @returns {{id: string, setLabel: (label: string) => void, remove: () => void}}
     */
    button(options = {}) {
        const id = options.id || this.nextId('btn');
        const position = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'bottom-center'].includes(options.position)
            ? options.position
            : 'bottom-right';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `threestage-hud__btn threestage-hud__pos--${position}`;
        if (options.variant === 'primary' || options.variant === 'danger') {
            btn.classList.add(`threestage-hud__btn--${options.variant}`);
        }
        btn.textContent = String(options.label ?? 'Aktion');
        if (typeof options.onClick === 'function') {
            btn.addEventListener('click', (event) => {
                event.stopPropagation();
                options.onClick(event);
            });
        }
        this.registerWidget(id, btn);
        return {
            id,
            setLabel: (label) => {
                btn.textContent = String(label ?? '');
            },
            remove: () => this.remove(id)
        };
    }

    /**
     * Creates or updates a dark glass info card (e.g. planet details, unit stats, dialogue).
     * @param {object} [options] Card options (`id`, `title`, `subtitle`, `body`, `rows`, `actions`, `position`, `closable`).
     * @returns {{id: string, remove: () => void}}
     */
    card(options = {}) {
        const id = options.id || this.nextId('card');
        const position = ['right', 'left', 'center', 'bottom'].includes(options.position)
            ? options.position
            : 'right';
        const card = document.createElement('section');
        card.className = `threestage-hud__card threestage-hud__card--${position}`;

        const header = document.createElement('div');
        header.className = 'threestage-hud__card-header';
        const headingWrap = document.createElement('div');
        const title = document.createElement('h3');
        title.className = 'threestage-hud__card-title';
        title.textContent = String(options.title ?? 'Info');
        headingWrap.append(title);
        if (options.subtitle) {
            const sub = document.createElement('p');
            sub.className = 'threestage-hud__card-subtitle';
            sub.textContent = String(options.subtitle);
            headingWrap.append(sub);
        }
        header.append(headingWrap);

        if (options.closable !== false) {
            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'threestage-hud__card-close';
            closeBtn.setAttribute('aria-label', 'Schließen');
            closeBtn.textContent = '×';
            closeBtn.addEventListener('click', (event) => {
                event.stopPropagation();
                this.remove(id);
            });
            header.append(closeBtn);
        }
        card.append(header);

        if (options.body) {
            const body = document.createElement('p');
            body.className = 'threestage-hud__card-body';
            body.textContent = String(options.body);
            card.append(body);
        }

        if (Array.isArray(options.rows) && options.rows.length > 0) {
            const rowsEl = document.createElement('div');
            rowsEl.className = 'threestage-hud__card-rows';
            for (const row of options.rows) {
                if (!row || typeof row !== 'object') {
                    continue;
                }
                const rowEl = document.createElement('div');
                rowEl.className = 'threestage-hud__card-row';
                const lbl = document.createElement('span');
                lbl.textContent = String(row.label ?? '');
                const val = document.createElement('strong');
                val.textContent = String(row.value ?? '');
                rowEl.append(lbl, val);
                rowsEl.append(rowEl);
            }
            card.append(rowsEl);
        }

        if (Array.isArray(options.actions) && options.actions.length > 0) {
            const actionsEl = document.createElement('div');
            actionsEl.className = 'threestage-hud__card-actions';
            for (const action of options.actions) {
                if (!action || typeof action !== 'object') {
                    continue;
                }
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = action.variant === 'primary'
                    ? 'threestage-hud__card-action threestage-hud__card-action--primary'
                    : 'threestage-hud__card-action';
                btn.textContent = String(action.label ?? 'OK');
                if (typeof action.onClick === 'function') {
                    btn.addEventListener('click', (event) => {
                        event.stopPropagation();
                        action.onClick(event);
                    });
                }
                actionsEl.append(btn);
            }
            card.append(actionsEl);
        }

        this.registerWidget(id, card);
        return {
            id,
            remove: () => this.remove(id)
        };
    }

    /**
     * Mounts a custom HTMLElement directly into the HUD overlay at a standard anchor position.
     * @param {string} id Widget identifier.
     * @param {HTMLElement} element DOM node to mount.
     * @param {{position?: string}} [options] Optional anchor position.
     * @returns {{id: string, remove: () => void} | null}
     */
    mount(id, element, options = {}) {
        if (!(element instanceof HTMLElement)) {
            return null;
        }
        const widgetId = id || this.nextId('custom');
        const wrapper = document.createElement('div');
        const pos = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'bottom-center'].includes(options.position)
            ? options.position
            : 'top-left';
        wrapper.className = `threestage-hud__custom threestage-hud__pos--${pos}`;
        wrapper.append(element);
        this.registerWidget(widgetId, wrapper);
        return {
            id: widgetId,
            remove: () => this.remove(widgetId)
        };
    }

    /**
     * Removes a single mounted HUD widget by ID.
     * @param {string} id Widget identifier.
     */
    remove(id) {
        const element = this.widgets.get(id);
        if (element) {
            element.remove();
            this.widgets.delete(id);
        }
    }

    /**
     * Clears all active HUD widgets and toast timers.
     */
    clear() {
        for (const timerId of this.timers) {
            window.clearTimeout(timerId);
        }
        this.timers.clear();
        for (const element of this.widgets.values()) {
            element.remove();
        }
        this.widgets.clear();
        this.toastStack.textContent = '';
    }

    /**
     * Removes the HUD container cleanly from the DOM.
     */
    dispose() {
        this.clear();
        this.root.remove();
    }

}
