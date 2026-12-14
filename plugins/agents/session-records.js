/**
 * Resolve the official plugin-record helpers across DSH families.
 *
 * DSH `0.2.x` exports `appendPluginRecord` / `pluginRecordOf` from
 * `@deepseek-ai/dsh-session`; `0.3.0` moved both to
 * `@deepseek-ai/dsh-session-store` (the base profile's `session` row now
 * points there) and stopped exporting them from `dsh-session`. A bundle that
 * supports both hosts therefore has to probe: a static import from either
 * package fails to link on the other family.
 *
 * Nothing else differs between the two copies — same `plugin:<type>` grammar,
 * same lossless-JSON snapshot, same log position — so the first package that
 * exports both functions wins and the rest of this bundle keeps one call path.
 *
 * @module @banbolee/dsh-agents/session-records
 */

/**
 * @typedef {object} SessionRecordHelpers
 * @property {Function} appendPluginRecord official writer for one `plugin:` record.
 * @property {Function} pluginRecordOf official reader for committed events.
 */

/**
 * Pick the helpers out of one loaded module namespace.
 * @param {unknown} loaded resolved module namespace, or anything else a loader returned.
 * @returns {SessionRecordHelpers | undefined} the pair, or undefined when the module does not export both.
 */
export function sessionRecordHelpers(loaded) {
  if (typeof loaded !== 'object' || loaded === null) return undefined
  const { appendPluginRecord, pluginRecordOf } = /** @type {Record<string, unknown>} */ (loaded)
  if (typeof appendPluginRecord !== 'function' || typeof pluginRecordOf !== 'function') return undefined
  return { appendPluginRecord, pluginRecordOf }
}

/**
 * Load the helpers from the first package that provides them.
 *
 * `0.3.x` is tried first because it is the family where `dsh-session` lost the
 * exports; a host that ships both packages still resolves the store copy. A
 * package that exists but does not export the pair is skipped rather than
 * treated as a match, so a future rename cannot silently bind `undefined`.
 *
 * @param {(specifier: string) => Promise<unknown>} [load] dynamic importer; injectable for tests.
 * @returns {Promise<SessionRecordHelpers>} the first complete pair.
 * @throws when neither package is installed or neither exports the pair.
 */
export async function loadSessionRecordHelpers(load = (specifier) => import(specifier)) {
  for (const specifier of ['@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-session']) {
    let loaded
    try {
      loaded = await load(specifier)
    } catch {
      continue
    }
    const helpers = sessionRecordHelpers(loaded)
    if (helpers !== undefined) return helpers
  }
  throw new Error(
    'banbo-agents: no installed DSH package exports appendPluginRecord/pluginRecordOf '
    + '(expected @deepseek-ai/dsh-session-store for 0.3 or @deepseek-ai/dsh-session for 0.2)',
  )
}

const helpers = await loadSessionRecordHelpers()

export const appendPluginRecord = helpers.appendPluginRecord
export const pluginRecordOf = helpers.pluginRecordOf
