import {Group} from 'three';
import {MODEL_PREFIX} from '../Data/Constants.js';

export class Props {

    /**
     * Builds an independent scene node using the loaded model's shared resources.
     */
    createProp(source, asset, id) {
        const prop = new Group();
        prop.userData.projectKey = id;
        prop.userData.projectAsset = asset;
        if (source.userData?.defaultWind) {
            prop.userData.wind = {...source.userData.defaultWind};
        }
        if (source.userData?.defaultNebulaCloud) {
            prop.userData.nebulaCloud = {...source.userData.defaultNebulaCloud};
        }
        prop.add(source.clone());
        return prop;
    }

    /**
     * Creates the model instances referenced by the saved scene.
     */
    addProps(group, models, objects) {
        for (const [path, state] of Object.entries(objects)) {
            if (!path.startsWith(MODEL_PREFIX)) {
                continue;
            }
            const id = path.slice(MODEL_PREFIX.length);
            if (id.includes('/')) {
                continue;
            }
            const {asset, type} = state ?? {};
            if (!id || type !== 'Group' || typeof asset !== 'string' || !Object.hasOwn(models, asset)) {
                throw new Error('Die Datei enthält ein Modell mit einem unbekannten Asset oder Typ.');
            }

            group.add(this.createProp(models[asset], asset, id));
        }
    }

}
