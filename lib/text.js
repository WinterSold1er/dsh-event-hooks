/**
 * Small text helpers shared by the notification path.
 */

/**
 * Collapse whitespace and clip the text so a notification body stays readable
 * on a lock screen.
 *
 * @param {string} text
 * @param {number} [limit]
 * @returns {string}
 */
export function clip(text, limit = 180) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (flat.length <= limit) return flat
  return `${flat.slice(0, Math.max(0, limit - 1)).trimEnd()}…`
}