/**
 * The plugin-record helper seam — DSH 0.2.x vs 0.3.x.
 *
 * `0.2.x` exports `appendPluginRecord` / `pluginRecordOf` from
 * `@deepseek-ai/dsh-session`; `0.3.0` moved both to
 * `@deepseek-ai/dsh-session-store` and stopped exporting them from
 * `dsh-session`. A static import from either package is a link-time failure on
 * the other family, so the bundle resolves the pair at load time. These cases
 * pin the resolution order and the fail-loud outcome, plus one round trip
 * through the real session log to prove the bound pair still works.
 */

import { describe, expect, it } from 'vitest'

import { Context } from '@deepseek-ai/cordis'
import { SessionStore } from '@deepseek-ai/dsh-session'

import { childAuthority, readChildAuthority, writeChildAuthority } from '../child-authority.js'
import {
  appendPluginRecord,
  loadSessionRecordHelpers,
  pluginRecordOf,
  sessionRecordHelpers,
} from '../session-records.js'

const pair = {
  appendPluginRecord: () => 1,
  pluginRecordOf: () => undefined,
}

describe('sessionRecordHelpers', () => {
  it('accepts exactly a module that exports both functions', () => {
    expect(sessionRecordHelpers(pair)).toStrictEqual(pair)
    expect(sessionRecordHelpers({ ...pair, extra: true })).toMatchObject(pair)
  })

  it('rejects modules that export only one half or nothing at all', () => {
    expect(sessionRecordHelpers({ appendPluginRecord: pair.appendPluginRecord })).toBeUndefined()
    expect(sessionRecordHelpers({ pluginRecordOf: pair.pluginRecordOf })).toBeUndefined()
    expect(sessionRecordHelpers({})).toBeUndefined()
    expect(sessionRecordHelpers(null)).toBeUndefined()
    expect(sessionRecordHelpers('appendPluginRecord')).toBeUndefined()
  })
})

describe('loadSessionRecordHelpers', () => {
  it('prefers the 0.3 store package', async () => {
    const loaded: string[] = []
    const helpers = await loadSessionRecordHelpers(async (specifier) => {
      loaded.push(specifier)
      return pair
    })
    expect(helpers).toStrictEqual(pair)
    expect(loaded).toEqual(['@deepseek-ai/dsh-session-store'])
  })

  it('falls back to 0.2 session when the store package is absent', async () => {
    const loaded: string[] = []
    const helpers = await loadSessionRecordHelpers(async (specifier) => {
      loaded.push(specifier)
      if (specifier === '@deepseek-ai/dsh-session-store') throw new Error('ERR_MODULE_NOT_FOUND')
      return pair
    })
    expect(helpers).toStrictEqual(pair)
    expect(loaded).toEqual(['@deepseek-ai/dsh-session-store', '@deepseek-ai/dsh-session'])
  })

  it('skips a package that resolves but does not export the pair', async () => {
    const helpers = await loadSessionRecordHelpers(async (specifier) => (
      specifier === '@deepseek-ai/dsh-session-store' ? { somethingElse: true } : pair
    ))
    expect(helpers).toStrictEqual(pair)
  })

  it('fails loud when no installed package exports the pair', async () => {
    await expect(loadSessionRecordHelpers(async () => ({}))).rejects.toThrow(/appendPluginRecord/u)
  })
})

describe('the resolved pair drives the real plugin-record API', () => {
  it('round-trips the child-authority record through the installed session log', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    try {
      const session = ctx.sessions.create(undefined, { meta: { cwd: process.cwd(), origin: 'subagent' } })
      writeChildAuthority(
        session,
        childAuthority({ agentId: 'worker', mainAgentId: 'lead', persona: '# Worker\n', toolFilter: { allow: ['read'] } }),
        appendPluginRecord,
      )
      const read = readChildAuthority(session, pluginRecordOf)
      expect(read.state).toBe('valid')
      expect(read.authority).toMatchObject({ agentId: 'worker', persona: '# Worker\n', allow: ['read'] })
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
