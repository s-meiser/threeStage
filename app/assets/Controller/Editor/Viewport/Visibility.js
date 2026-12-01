export class Visibility {

    /**
     * Checks whether an object and all of its ancestors are visible.
     */
    isVisible(object) {
        for (let parent = object; parent; parent = parent.parent) {
            if (!parent.visible) {
                return false;
            }
        }
        return true;
    }

}
