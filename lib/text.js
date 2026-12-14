/**
 * Small text helpers shared by the hook runner and the event summaries.
 */

/**
 * Collapse whitespace and clip the text so a log line, an event summary or a
 * hook payload stays readable.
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
