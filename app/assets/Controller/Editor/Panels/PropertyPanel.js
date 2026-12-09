/** Creates property controls from Twig templates and applies edits to their live values. */
export class PropertyPanel {
    /**
     * @param {HTMLElement} root Container for the property sections.
     * @param {HTMLElement} sidebar Sidebar containing the shared templates.
     * @param {() => void} onEdit Called when a property is updated.
     * @param {AbortSignal} signal Removes the event listener when the editor closes.
     */
    constructor(root, sidebar, onEdit, signal) {
        this.root = root;
        this.sectionTemplate = sidebar.querySelector('[data-editor-properties-template]');
        this.fieldTemplate = sidebar.querySelector('[data-editor-field-template]');
        this.onEdit = onEdit;
        this.inputs = new Map();
        root.addEventListener('change', this.apply, {signal});
    }

    /**
     * Displays the fields for the selected scene object or scene settings.
     * @param {PropertySection[]} sections Property sections to render.
     */
    show(sections) {
        this.inputs.clear();
        this.root.replaceChildren(...sections.map(({id, label, fields, open, actions}) => {
            const section = this.sectionTemplate.content.firstElementChild.cloneNode(true);
            if (id) {
                section.dataset.propertySection = id;
            }
            section.open = Boolean(open);
            section.querySelector('summary').textContent = label;
            section.lastElementChild.append(...fields.map((field) => this.createField(field)));
            if (actions) {
                section.append(actions);
            }
            return section;
        }));
        this.refresh();
    }

    /**
     * Creates a label and input for a property.
     * @param {PropertyField} field Property definition.
     * @returns {HTMLLabelElement}
     */
    createField(field) {
        const row = this.fieldTemplate.content.firstElementChild.cloneNode(true);
        row.firstElementChild.textContent = field.label;
        const select = field.type === 'select';
        const input = row.querySelector(select ? 'select' : 'input');
        row.querySelector(select ? 'input' : 'select').remove();
        if (!select) {
            input.type = field.type;
        }
        input.required = Boolean(field.required || field.type === 'number');
        if (field.pattern !== undefined) {
            input.pattern = field.pattern;
        }
        if (field.maxLength !== undefined) {
            input.maxLength = field.maxLength;
        }
        if (field.placeholder !== undefined) {
            input.placeholder = field.placeholder;
        }
        if (field.type === 'number') {
            input.step = field.step ?? 'any';
            if (field.min !== undefined) {
                input.min = field.min;
            }
            if (field.max !== undefined) {
                input.max = field.max;
            }
        }
        this.inputs.set(input, field);
        return row;
    }

    /** @param {Event} event Change from a property input. */
    apply = (event) => {
        const input = event.target;
        const field = this.inputs.get(input);
        if (!field) {
            return;
        }
        if (input.validity.valid) {
            const value = {number: input.valueAsNumber, checkbox: input.checked}[input.type] ?? input.value;
            if (value !== field.read()) {
                field.write(value);
                if (!field.contextOnly) {
                    this.onEdit();
                }
            }
        }
        if (field.refresh) {
            this.refresh();
        } else {
            this.refreshInput(input, field);
        }
    };

    /** Updates all controls after changing the selected instance. */
    refresh() {
        for (const [input, field] of this.inputs) {
            this.refreshInput(input, field);
        }
    }

    /**
     * Shows the current value after an edit.
     * @param {HTMLInputElement | HTMLSelectElement} input Property input.
     * @param {PropertyField} field Property definition.
     */
    refreshInput(input, field) {
        const value = field.read();
        if (field.options) {
            input.replaceChildren(...field.options().map(({label, value}) => new Option(label, value)));
        }
        if (input.type === 'checkbox') {
            input.checked = value;
        } else if (typeof value === 'number') {
            input.valueAsNumber = Number(value.toPrecision(10));
        } else {
            input.value = value;
        }
    }
}
