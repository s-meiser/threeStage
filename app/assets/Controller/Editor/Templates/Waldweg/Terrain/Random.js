export class Random {

    /**
     * Produces a deterministic pseudo-random sequence for the given seed.
     */
    createGenerator(seed) {
        let current = seed;
        return () => {
            current = (Math.imul(1664525, current) + 1013904223) >>> 0;
            return current / 4294967296;
        };
    }

}
