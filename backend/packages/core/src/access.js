// @ts-check

/** Ordered access levels, lowest first. See docs/access-levels.md. */
// viewer: read-only (may save personal settings); contributor: may also write data through writable items.
export const ACCESS_LEVELS = /** @type {const} */ (['viewer', 'contributor', 'editor', 'admin', 'superadmin']);

/** @typedef {typeof ACCESS_LEVELS[number]} AccessLevel */

/** @param {string} level */
export function isAccessLevel(level) {
  return /** @type {readonly string[]} */ (ACCESS_LEVELS).includes(level);
}

/**
 * True if `level` is at least `required`.
 * @param {string | null | undefined} level
 * @param {AccessLevel} required
 */
export function levelAtLeast(level, required) {
  if (!level || !isAccessLevel(level)) return false;
  return ACCESS_LEVELS.indexOf(/** @type {AccessLevel} */ (level)) >= ACCESS_LEVELS.indexOf(required);
}

/**
 * Level a session works at outside config mode: "contributor", or "viewer" if that is the maximum.
 * @param {AccessLevel} maxLevel
 * @returns {AccessLevel}
 */
export function normalLevel(maxLevel) {
  return maxLevel === 'viewer' ? 'viewer' : 'contributor';
}
