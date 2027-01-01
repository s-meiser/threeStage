import {TEMPLATE_DIRECTORY} from '../Data/Constants.js';

export class TemplateRegistry {

    constructor() {
        this.templates = new Map([
            ['empty', {
                id: 'empty',
                label: 'Empty',
                description: 'Leere Szene mit flacher Ebene',
                manifest: 'Empty/template.json'
            }],
            ['space', {
                id: 'space',
                label: 'Weltraum (Ohne Terrain)',
                description: 'Freier 3D-Weltraum ohne Bodenfläche mit Sternenfeld & Nebel',
                manifest: 'Space/template.json'
            }],
            ['waldweg', {
                id: 'waldweg',
                label: 'Waldweg',
                description: 'Waldweg mit Hügeln, Modellen & Gräsern',
                manifest: 'Waldweg/template.json'
            }]
        ]);
    }

    /**
     * Returns all registered scene templates in menu display order.
     */
    list() {
        return [...this.templates.values()];
    }

    /**
     * Returns a template registration entry by ID.
     */
    get(id) {
        return this.templates.get(id) ?? null;
    }

    /**
     * Resolves the published URL of a template's manifest JSON.
     */
    resolveManifestUrl(id) {
        const entry = this.templates.get(id);
        if (!entry) {
            throw new Error(`Unbekannte Vorlage: ${id}`);
        }
        return new URL(`${TEMPLATE_DIRECTORY}${entry.manifest}`, window.location.origin);
    }

}
