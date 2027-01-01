import {ObjectProperties} from './ObjectProperties.js';

/**
 * Builds the live scene-level environment property sections (fog, background, exposure, shadows, and global wind).
 */
export class ScenePropertiesPanel {
    objectProperties = new ObjectProperties();

    /**
     * Constructs PropertyPanel section descriptors for the active scene's environment and wind state.
     * @param {import('../Scenes/EmptyScene.js').EmptyScene} trail Active editor scene.
     * @returns {Array<{label: string, open: boolean, fields: Array<object>}>}
     */
    buildSections(trail) {
        const {scene, renderer, fog, background, wind, spaceBackdrop} = trail;
        const sections = [
            {
                label: 'Nebel', open: true,
                fields: [
                    {
                        label: 'Aktiv', type: 'checkbox',
                        read: () => scene.fog !== null,
                        write: (active) => { scene.fog = active ? fog : null; }
                    },
                    this.objectProperties.property(fog, 'color', 'Farbe', 'color'),
                    this.objectProperties.property(fog, 'density', 'Dichte', 'number', {min: 0})
                ]
            },
            {
                label: 'Hintergrund', open: true,
                fields: [
                    {
                        label: 'Volltonfarbe', type: 'checkbox',
                        read: () => scene.background !== null,
                        write: (active) => { scene.background = active ? background.color : null; }
                    },
                    this.objectProperties.property(background, 'color', 'Farbe', 'color')
                ]
            },
            {
                label: 'Darstellung', open: true,
                fields: [
                    this.objectProperties.property(renderer, 'toneMappingExposure', 'Belichtung', 'number', {min: 0}),
                    this.objectProperties.property(renderer.shadowMap, 'enabled', 'Schatten', 'checkbox')
                ]
            }
        ];

        if (spaceBackdrop) {
            sections.push({
                label: 'Weltraum-Hintergrund',
                open: true,
                fields: [
                    {
                        label: 'Sternenfeld',
                        type: 'checkbox',
                        read: () => Boolean(spaceBackdrop.stars),
                        write: (value) => {
                            spaceBackdrop.stars = Boolean(value);
                            spaceBackdrop.syncVisuals();
                        }
                    },
                    {
                        label: 'Sternen-Glühen',
                        type: 'number',
                        min: 0.2,
                        max: 2.5,
                        step: 0.05,
                        read: () => spaceBackdrop.starGlow,
                        write: (value) => {
                            spaceBackdrop.starGlow = Math.max(0.2, Math.min(2.5, value));
                            spaceBackdrop.syncVisuals();
                        }
                    },
                    {
                        label: 'Hintergrund-Nebel',
                        type: 'number',
                        min: 0,
                        max: 1.5,
                        step: 0.05,
                        read: () => spaceBackdrop.nebulaOpacity,
                        write: (value) => {
                            spaceBackdrop.nebulaOpacity = Math.max(0, Math.min(1.5, value));
                            spaceBackdrop.syncVisuals();
                        }
                    }
                ]
            });
        }

        if (wind) {
            const windField = (key, label, type = 'number', limits = {}) => ({
                label,
                type,
                ...limits,
                read: () => wind[key],
                write: (value) => {
                    wind[key] = type === 'checkbox' ? Boolean(value) : value;
                    wind.syncUniforms();
                }
            });
            const posField = (axis, label) => ({
                label,
                type: 'number',
                read: () => wind.position[axis],
                write: (value) => {
                    wind.position[axis] = value;
                    wind.syncUniforms();
                }
            });
            sections.push({
                label: 'Wind',
                open: Boolean(wind.active),
                fields: [
                    windField('active', 'Aktiv', 'checkbox'),
                    windField('strength', 'Stärke', 'number', {min: 0, max: 2.5}),
                    windField('speed', 'Geschwindigkeit', 'number', {min: 0.1, max: 6}),
                    windField('direction', 'Richtung (°)', 'number', {min: 0, max: 360}),
                    windField('turbulence', 'Turbulenz', 'number', {min: 0, max: 1}),
                    posField('x', 'Position X'),
                    posField('y', 'Position Y'),
                    posField('z', 'Position Z'),
                    windField('radius', 'Radius (0 = global)', 'number', {min: 0})
                ]
            });
        }

        return sections;
    }

}
