import {DirectionalLight, Group, HemisphereLight, PointLight} from 'three';

export class Lighting {

    /**
     * Creates the default light group for an editor scene.
     */
    addLights(scene) {
        const sky = new HemisphereLight(0xdbe7f3, 0x454943, 1.15);
        sky.name = 'Himmelslicht';
        sky.position.set(0, 1, 0);
        sky.userData.projectKey = 'sky';

        const sun = new DirectionalLight(0xfff4e0, 2.2);
        sun.name = 'Sonne';
        sun.position.set(11, 14, 8);
        sun.castShadow = true;
        sun.userData.projectKey = 'sun';
        sun.target.name = 'Sonnenziel';
        sun.target.userData.projectKey = 'sun-target';
        sun.shadow.mapSize.set(1024, 1024);
        sun.shadow.autoUpdate = false;
        sun.shadow.needsUpdate = true;
        Object.assign(sun.shadow.camera, {left: -20, right: 20, top: 20, bottom: -20, far: 65});
        sun.shadow.camera.updateProjectionMatrix();

        const lantern = new PointLight(0xffaa55, 0, 5, 2);
        lantern.name = 'Laterne';
        lantern.position.set(0, 2, 0);
        lantern.userData.projectKey = 'lantern';

        const lights = new Group();
        lights.name = 'Licht';
        lights.add(sky, sun, sun.target, lantern);
        scene.add(lights);
        return lights;
    }

}
