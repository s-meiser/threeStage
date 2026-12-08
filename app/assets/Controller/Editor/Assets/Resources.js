export class Resources {

    /**
     * Disposes of geometries, materials, textures, and shadows across the given object trees.
     */
    disposeObjects(...roots) {
        const geometries = new Set();
        const materials = new Set();
        const textures = new Set();
        const collect = (object) => {
            if (object.isInstancedMesh) {
                object.dispose();
            }
            if (object.isLight) {
                object.shadow?.dispose();
            }
            if (!object.isMesh) {
                return;
            }
            geometries.add(object.geometry);
            for (const material of [object.material].flat()) {
                materials.add(material);
                for (const value of Object.values(material)) {
                    if (value?.isTexture) {
                        textures.add(value);
                    }
                }
            }
        };

        for (const root of roots) {
            root?.traverse(collect);
        }
        for (const texture of textures) {
            texture.source.data?.close?.();
            texture.dispose();
        }
        for (const material of materials) {
            material.dispose();
        }
        for (const geometry of geometries) {
            geometry.dispose();
        }
    }

    /**
     * Finds the resources retained by the loaded GLBs so scene edits can copy them on write.
     * @param {import('three').Object3D} sources Root object tree of source GLB models.
     * @param {WeakSet<object>} [shared=new WeakSet()] Target set to populate with shared resources.
     * @returns {WeakSet<object>}
     */
    sharedResources(sources, shared = new WeakSet()) {
        sources.traverse((object) => {
            if (!object.isMesh) {
                return;
            }
            if (object.geometry) {
                shared.add(object.geometry);
            }
            for (const material of [object.material].flat()) {
                shared.add(material);
                for (const value of Object.values(material)) {
                    if (value?.isTexture) {
                        shared.add(value);
                    }
                }
            }
        });
        return shared;
    }

    /**
     * Releases copies created by material and UV edits on a GLB instance.
     */
    disposeModelEdits(root, shared) {
        const edits = new Set();
        root.traverse((object) => {
            if (!object.isMesh) {
                return;
            }
            if (object.geometry && !shared?.has(object.geometry)) {
                edits.add(object.geometry);
            }
            for (const material of [object.material].flat()) {
                if (!shared?.has(material)) {
                    edits.add(material);
                    for (const value of Object.values(material)) {
                        if (value?.isTexture && !shared?.has(value)) {
                            edits.add(value);
                        }
                    }
                }
            }
        });
        for (const resource of edits) {
            resource.dispose();
        }
    }

    /**
     * Returns a material slot that can be edited without changing other copies of a model.
     */
    writableMaterial(mesh, index, shared) {
        const array = Array.isArray(mesh.material);
        const material = array ? mesh.material[index] : mesh.material;
        if (!shared?.has(material)) {
            return material;
        }
        const copy = material.clone();
        if (array) {
            const slots = mesh.material.slice();
            slots[index] = copy;
            mesh.material = slots;
        } else {
            mesh.material = copy;
        }
        return copy;
    }

    /**
     * Returns a texture wrapper that can be edited without changing shared UV settings.
     */
    writableTexture(material, key, shared) {
        if (shared?.has(material[key])) {
            material[key] = material[key].clone();
            material.needsUpdate = true;
        }
        return material[key];
    }

}
