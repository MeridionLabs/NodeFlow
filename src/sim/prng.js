// Seeded PRNG (Mulberry32) for reproducible discrete-event simulation.
//
// Strict rule: pure JavaScript — no DOM, no Math.random(), no Date.now().
// The same seed always produces the same sequence, so every simulation run is
// 100% reproducible in Node unit tests and browsers.

/**
 * Mulberry32: small, fast, statistically decent PRNG (32-bit state).
 *
 * @param {number} seed Initial 32-bit seed.
 * @returns {() => number} Function returning a float in [0, 1).
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Create a reusable seeded RNG with integer helpers.
 *
 * @param {number} seed Initial 32-bit seed.
 * @returns {{
 *   next: () => number,
 *   float: (min?: number, max?: number) => number,
 *   int: (min: number, max: number) => number,
 *   bool: (p?: number) => boolean,
 *   range: (min: number, max: number) => number,
 *   shuffle: <T>(arr: T[]) => T[],
 * }}
 */
export function createRng(seed) {
  const next = mulberry32(seed);

  /**
   * Uniform float in [min, max).
   * @param {number} [min=0]
   * @param {number} [max=1]
   * @returns {number}
   */
  function float(min = 0, max = 1) {
    return min + next() * (max - min);
  }

  /**
   * Inclusive integer in [min, max].
   * @param {number} min
   * @param {number} max
   * @returns {number}
   */
  function int(min, max) {
    if (max < min) [min, max] = [max, min];
    return Math.floor(float(min, max + 1));
  }

  /**
   * Boolean with probability p (default 0.5) of true.
   * @param {number} [p=0.5]
   * @returns {boolean}
   */
  function bool(p = 0.5) {
    return next() < p;
  }

  /**
   * Integer in [min, max] (inclusive), same as int.
   * @param {number} min
   * @param {number} max
   * @returns {number}
   */
  function range(min, max) {
    return int(min, max);
  }

  /**
   * Returns a new shuffled array (Fisher–Yates). Does not mutate the input.
   * @template T
   * @param {T[]} arr
   * @returns {T[]}
   */
  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(float(0, i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  return { next, float, int, bool, range, shuffle };
}

export default createRng;
