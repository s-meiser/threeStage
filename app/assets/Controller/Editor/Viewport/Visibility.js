export class Visibility {

    /**
     * Checks whether an object and all of its ancestors are visible.
     * @param {import('three').Object3D | null | undefined} object Scene object to test.
     * @returns {boolean}
     */
    isVisible(object) {
        for (let parent = object; parent; parent = parent.parent) {
            if (!parent.visible) {
                return false;
            }
        }
        return true;
    }

    /**
     * Checks whether an object or any of its ancestors is locked for 3D viewport interaction.
     * @param {import('three').Object3D | null | undefined} object Scene object to test.
     * @returns {boolean}
     */
    isLocked(object) {
        for (let parent = object; parent; parent = parent.parent) {
            if (parent.userData?.locked) {
                return true;
            }
        }
        return false;
    }

}
