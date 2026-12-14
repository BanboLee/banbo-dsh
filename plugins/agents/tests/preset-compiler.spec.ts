/**
 * Specification for `plugins/agents/preset-compiler.js`.
 *
 * Three responsibilities, all testable offline:
 *
 *   - **Template rendering** — the two preset rows this bundle ships in
 *     `cordis.patch.yml` are the template with the agent id substituted, and
 *     nothing else. A hand-edited preset row is a defect this suite catches.
 *   - **Standard inventory** — a digest of the official `standard` preset row
 *     (0.1.7 ships it in `@deepseek-ai/dsh-web-app`'s
 *     `presets/standard.patch.yml`) the template was derived from, plus the
 *     template's own recorded digest. It exists so a harness upgrade cannot let
 *     our copy rot silently (§8.3).
 *   - **Generation compilation** — the effective catalog is published as an
 *     immutable ABI generation, activated by swapping one `current` pointer
 *     (§8.6). Presets are NOT compiled here any more: 0.1.7 declares them as
 *     rows, so a user preset is a row in the user's own profile patch.
 */

import { createRequire } from 'node:module'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  COMPLETE_MARKER,
  PARTIAL_PREFIX,
  compilePresets,
  computeStandardInventory,
  installPointerLink,
  readCurrentGeneration,
  renderComposition,
  standardCompositionPath,
  standardPresetPlugins,
} from '../preset-compiler.js'
import { FORBIDDEN_DELEGATION_TOOLS } from '../schema.js'

const require = createRequire(import.meta.url)
const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const templateText = readFileSync(join(pluginRoot, 'templates', 'agent.cordis.template.yml'), 'utf8')
const patchText = readFileSync(join(pluginRoot, 'cordis.patch.yml'), 'utf8')
const inventoryPath = join(pluginRoot, 'templates', 'dsh-standard-inventory.json')

/** What one complete 0.1.7 generation contains: the ABI manifest and its marker. */
const GENERATION_CONTENTS = ['abi.json', COMPLETE_MARKER]

/** The agent ids one generation published, in ABI order. */
function abiAgentIds(generationDir: string): string[] {
  const abi = JSON.parse(readFileSync(join(generationDir, 'abi.json'), 'utf8')) as {
    agents: Array<{ id: string }>
  }
  return abi.agents.map((agent) => agent.id)
}

/** Parse any YAML here with the `!!js` gates left as inert strings. */
function parseYaml(text: string): Array<Record<string, unknown>> {
  const { parseDocument } = require('yaml') as typeof import('yaml')
  const document = parseDocument(text, { schema: 'core', merge: false })
  if (document.errors.length > 0) throw document.errors[0]
  return document.toJS() as Array<Record<string, unknown>>
}

/** The preset rows this bundle declares, in patch order. */
function presetRows(): Array<Record<string, unknown>> {
  return parseYaml(patchText)
    .flatMap((patch) => (Array.isArray(patch.insert) ? patch.insert as Array<Record<string, unknown>> : []))
    .filter((row) => row.name === '@deepseek-ai/dsh-agent-preset')
}

/** The `id`-keyed view of one inventory's rows. */
const byId = (rows: readonly InventoryRow[]): Map<string, InventoryRow> =>
  new Map(rows.filter((row) => row.id !== undefined).map((row) => [row.id as string, row]))

/**
 * The installed official `standard` preset, plus the version of the package
 * that carries it.
 *
 * Two anchors, like the module resolution the Loader itself performs: this
 * package's own `require` (a profile that installed the web bundle), then the
 * global `dsh` installation, which carries `@deepseek-ai/dsh-web-app` as a
 * dependency. The drift gate is meaningful only against the release the
 * inventory records, so the version travels with the rows.
 */
function officialComposition(): { rows: Array<Record<string, unknown>>, version?: string } | undefined {
  const path = standardCompositionPath()
  if (path !== undefined) {
    return {
      rows: standardPresetPlugins(readFileSync(path, 'utf8')),
      version: manifestVersion(join(dirname(dirname(path)), 'package.json')),
    }
  }
  const file = globalDshFile('@deepseek-ai/dsh-web-app', join('presets', 'standard.patch.yml'))
  if (file === undefined) return undefined
  const manifest = globalDshFile('@deepseek-ai/dsh-web-app', 'package.json')
  return {
    rows: standardPresetPlugins(readFileSync(file, 'utf8')),
    version: manifest === undefined ? undefined : manifestVersion(manifest),
  }
}

/** The `version` field of one package manifest, or undefined when unreadable. */
function manifestVersion(path: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (typeof parsed !== 'object' || parsed === null || !('version' in parsed)) return undefined
    return typeof parsed.version === 'string' ? parsed.version : undefined
  } catch {
    return undefined
  }
}

/** Resolve one file inside a package installed beside the global `dsh`. */
function globalDshFile(packageName: string, relativePath: string): string | undefined {
  const dsh = (process.env.PATH ?? '')
    .split(delimiter)
    .map((directory) => join(directory, 'dsh'))
    .find((candidate) => existsSync(candidate))
  if (dsh === undefined) return undefined
  const dshRoot = dirname(dirname(realpathSync(dsh)))
  for (const candidate of [
    join(dshRoot, 'node_modules', packageName),
    join(dirname(dirname(dshRoot)), packageName),
  ]) {
    const file = join(candidate, relativePath)
    if (existsSync(file)) return file
  }
  return undefined
}

/** One parsed composition row, as `computeStandardInventory` reports it. */
interface InventoryRow {
  id?: string
  name?: string
  disabled?: unknown
  isolate?: unknown
  config?: unknown
}

/**
 * Every key path reachable in a config value, sorted.
 *
 * Recurses through objects and arrays so a field dropped anywhere in a row's
 * config changes this list — that is what makes the R1 defect class visible.
 */
function configKeyPaths(value: unknown, prefix = ''): string[] {
  if (value === null || typeof value !== 'object') return []
  const paths: string[] = []
  const entries = Array.isArray(value)
    ? value.map((child, index) => [String(index), child] as const)
    : Object.entries(value as Record<string, unknown>)
  for (const [key, child] of entries) {
    const path = prefix === '' ? key : `${prefix}.${key}`
    paths.push(path)
    paths.push(...configKeyPaths(child, path))
  }
  return paths.sort()
}

const scratch: string[] = []
function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'banbo-compiler-'))
  scratch.push(dir)
  return dir
}
afterEach(() => {
  while (scratch.length > 0) rmSync(scratch.pop()!, { recursive: true, force: true })
})

/**
 * The private names the §8.7 replace fallback parks the live pointer under
 * while it installs a new one. An activation must never leave one behind.
 */
const parkedPointers = (root: string): string[] =>
  readdirSync(join(root, '.generated')).filter((name) => name.startsWith('.current.previous'))

/** A definition carrying a main form, as `validateAgentDefinition` returns it. */
const mainAgent = (id: string, patch: Record<string, unknown> = {}) => ({
  id,
  displayName: id,
  description: `${id} probe`,
  allowedChildren: [],
  main: {
    presetId: id,
    persona: 'prompts/lead-main.md',
    tools: ['read'],
    maxDepth: 1,
    budget: {
      maxConcurrentChildren: 6,
      maxBatchWidth: 4,
      foregroundDeadlineMs: 900_000,
      backgroundDeadlineMs: 1_800_000,
      batchDeadlineMs: 600_000,
      drainGraceMs: 30_000,
    },
    ...(patch.main as Record<string, unknown> ?? {}),
  },
  ...patch,
})

/* ---------------------------------------------------- template rendering --- */

describe('renderComposition', () => {
  it('substitutes every placeholder', () => {
    const rendered = renderComposition(templateText, 'my-lead')
    expect(rendered).not.toContain('{{agentId}}')
    // Asserted on the PARSED value rather than the raw spelling: the template QUOTES
    // the placeholder (`agentId: '{{agentId}}'`) so the unrendered template is valid
    // YAML with a string value. A bare `{{agentId}}` parses as a flow mapping
    // (`{ agentId: null }`), which silently hid the placeholder from every
    // value-level scan — the hole the quoting closes.
    const { parseDocument } = require('yaml') as typeof import('yaml')
    const parsed = parseDocument(rendered, { schema: 'core', merge: false }).toJS() as Array<{
      id?: string
      config?: Record<string, unknown>
    }>
    const runtime = parsed.find((row) => row.id === 'banbo-main-runtime')
    expect(runtime?.config?.['agentId']).toBe('my-lead')
  })

  it('leaves every other byte untouched', () => {
    const rendered = renderComposition(templateText, 'my-lead')
    expect(rendered.length).toBe(templateText.length - '{{agentId}}'.length * 2 + 'my-lead'.length * 2)
  })

  it('rejects an id that is not a usable agent id', () => {
    expect(() => renderComposition(templateText, 'Not An Id')).toThrow(/agent id/i)
  })
})

describe('the shipped preset rows are the template, not hand-written copies', () => {
  it('declares one @deepseek-ai/dsh-agent-preset row per built-in preset', () => {
    expect(presetRows().map((row) => row.id).sort()).toEqual(['preset-banbo', 'preset-planner'])
    for (const row of presetRows()) {
      const config = row.config as Record<string, unknown>
      expect(row.name).toBe('@deepseek-ai/dsh-agent-preset')
      expect(row.id).toBe(`preset-${config.id}`)
    }
  })

  for (const id of ['banbo', 'planner']) {
    it(`preset-${id}'s plugins equal the rendered template`, () => {
      const row = presetRows().find((candidate) => (candidate.config as Record<string, unknown>).id === id)
      expect(row, `preset-${id} must be declared`).toBeDefined()
      const config = row!.config as Record<string, unknown>
      expect(config.plugins).toEqual(parseYaml(renderComposition(templateText, id)))
      // Both runtime rows carry THIS preset's agent id, and neither survives the
      // other preset's rendering by accident.
      const rendered = config.plugins as Array<Record<string, unknown>>
      const runtime = rendered.filter((child) => typeof child.name === 'string' && child.name.startsWith('@banbolee/dsh-agents/'))
      for (const child of runtime) expect((child.config as Record<string, unknown>).agentId).toBe(id)
      expect(JSON.stringify(config.plugins)).not.toContain('{{agentId}}')
    })
  }

  it('ships display metadata beside every composition', () => {
    for (const row of presetRows()) {
      const config = row.config as Record<string, unknown>
      expect(config.name, `${String(row.id)} needs a display name`).toEqual(expect.any(String))
      expect(config.description, `${String(row.id)} needs a description`).toEqual(expect.any(String))
      expect(config.order, `${String(row.id)} needs a roster order`).toEqual(expect.any(Number))
    }
  })

  it('leaves the preset registry row to the profile bundle that owns it', () => {
    // 0.1.7 keeps the roster in `@deepseek-ai/dsh-agent-preset-registry`, which
    // dsh-web-app inserts with `default: standard`. This bundle only DECLARES
    // presets; patching or inserting the same row again would either collide
    // with that entry or silently replace another bundle's roster config.
    const ids = parseYaml(patchText).flatMap((patch) => (Array.isArray(patch.insert) ? patch.insert as Array<Record<string, unknown>> : []))
    expect(ids.map((row) => row.name)).not.toContain('@deepseek-ai/dsh-agent-preset-registry')
    expect(patchText).not.toContain('agent-presets')
    expect(patchText).not.toContain('includeShippedRoot')
    expect(patchText).not.toContain('roots:')
  })
})

/* ------------------------------------------- forbidden delegation surface --- */

describe('the template keeps the official general-purpose delegation entries out', () => {
  /** Parse the composition with the `!!js` gates left as inert strings. */
  function parseComposition(text: string) {
    const { parseDocument } = require('yaml') as typeof import('yaml')
    return parseDocument(text, { schema: 'core', merge: false }).toJS() as Array<Record<string, unknown>>
  }

  it('registers no row whose tool name is a forbidden entry point', () => {
    const rows = parseComposition(renderComposition(templateText, 'probe'))
    const forbidden = ['subagent', 'subagent_fork', 'workflow', 'ralph', 'subagent_codex', 'subagent_claude_code']
    const names = rows
      .flatMap((row) => [row, ...(Array.isArray(row.config) ? row.config as Array<Record<string, unknown>> : [])])
      .map((row) => (row.config as Record<string, unknown> | undefined)?.toolName)
      .filter((value): value is string => typeof value === 'string')
    for (const tool of forbidden) expect(names, tool).not.toContain(tool)
  })

  it('registers no row for the official workflow or fork backends', () => {
    const rows = parseComposition(renderComposition(templateText, 'probe'))
    const ids = rows
      .flatMap((row) => [row, ...(Array.isArray(row.config) ? row.config as Array<Record<string, unknown>> : [])])
      .map((row) => row.id)
    for (const id of ['tool-workflow', 'workflow-worker-thread', 'tool-subagent', 'tool-subagent-fork', 'tool-ralph']) {
      expect(ids, id).not.toContain(id)
    }
  })

  it('keeps the control row that addresses already-existing children', () => {
    const rows = parseComposition(renderComposition(templateText, 'probe'))
    const ids = rows
      .flatMap((row) => [row, ...(Array.isArray(row.config) ? row.config as Array<Record<string, unknown>> : [])])
      .map((row) => row.id)
    // One row, not two: 0.2.2 registers `list_agents` from the control plugin
    // itself and dropped the separate `.../list-agents` subpath row.
    for (const id of ['tool-subagent-control']) expect(ids, id).toContain(id)
  })

  it('mounts both banbo-agents runtime rows with the agent id', () => {
    const rows = parseComposition(renderComposition(templateText, 'probe'))
    const runtime = rows.filter((row) => typeof row.name === 'string' && row.name.startsWith('@banbolee/dsh-agents/'))
    expect(runtime.map((row) => row.name).sort()).toEqual(['@banbolee/dsh-agents/delegation', '@banbolee/dsh-agents/main-runtime'])
    for (const row of runtime) expect((row.config as Record<string, unknown>).agentId).toBe('probe')
  })
})

/* ------------------------------------------------------- standard digest --- */

describe('computeStandardInventory — the §8.3 drift gate', () => {
  const sample = [
    '- id: alpha',
    "  name: '@deepseek-ai/dsh-alpha'",
    '- id: beta',
    "  name: '@deepseek-ai/dsh-beta'",
    '  disabled: true',
    '- id: grp',
    '  name: cordis:group',
    '  group: true',
    '  isolate:',
    '    engine: true',
    '  config:',
    '    - id: inner',
    "      name: '@deepseek-ai/dsh-inner'",
    '',
  ].join('\n')

  it('records every row, including nested group members', () => {
    const inventory = computeStandardInventory(sample)
    expect(inventory.rows.map((row) => row.id)).toEqual(['alpha', 'beta', 'grp', 'inner'])
  })

  it('records the disable gate, isolate realms, and complete non-group config', () => {
    const configured = sample.replace(
      "  name: '@deepseek-ai/dsh-alpha'",
      "  name: '@deepseek-ai/dsh-alpha'\n  config:\n    nested:\n      enabled: true\n      order: [a, b]",
    ).replace(
      "      name: '@deepseek-ai/dsh-inner'",
      "      name: '@deepseek-ai/dsh-inner'\n      config:\n        threshold: 3",
    )
    const inventory = computeStandardInventory(configured)
    expect(inventory.rows.find((row) => row.id === 'beta')!.disabled).toBe(true)
    expect(inventory.rows.find((row) => row.id === 'grp')!.isolate).toEqual({ engine: true })
    expect(inventory.rows.find((row) => row.id === 'alpha')!.config).toEqual({
      nested: { enabled: true, order: ['a', 'b'] },
    })
    expect(inventory.rows.find((row) => row.id === 'inner')!.config).toEqual({ threshold: 3 })
    expect(inventory.rows.find((row) => row.id === 'grp')).not.toHaveProperty('config')
  })

  it('produces a stable digest independent of source formatting', () => {
    // Same structure, different spelling: flow style for one row, a comment and
    // a blank line for another. Neither is a change to what is mounted.
    const same = sample
      .replace("- id: alpha\n  name: '@deepseek-ai/dsh-alpha'\n", "- {id: alpha, name: '@deepseek-ai/dsh-alpha'}\n")
      .replace('  disabled: true\n', '\n  # the disable gate, spelled the same way\n  disabled: true\n')
    expect(computeStandardInventory(same).digest).toBe(computeStandardInventory(sample).digest)
  })

  it('changes the digest when a row is added, removed or renamed', () => {
    const base = computeStandardInventory(sample).digest
    expect(computeStandardInventory(`${sample}\n- id: gamma\n  name: '@deepseek-ai/dsh-gamma'\n`).digest).not.toBe(base)
    expect(computeStandardInventory(sample.replace('dsh-beta', 'dsh-beta-renamed')).digest).not.toBe(base)
    expect(computeStandardInventory(sample.replace("- id: alpha\n  name: '@deepseek-ai/dsh-alpha'\n", '')).digest).not.toBe(base)
  })

  it('changes the digest when an isolate realm or any non-group config value changes', () => {
    const base = computeStandardInventory(sample).digest
    expect(computeStandardInventory(sample.replace('engine: true', 'engine: false')).digest).not.toBe(base)
    const configured = sample.replace(
      "  name: '@deepseek-ai/dsh-alpha'",
      "  name: '@deepseek-ai/dsh-alpha'\n  config:\n    nested:\n      value: before",
    )
    expect(computeStandardInventory(configured.replace('value: before', 'value: after')).digest)
      .not.toBe(computeStandardInventory(configured).digest)
  })

  it('records final runtime tool names, including config-driven names and model discovery', () => {
    const composition = [
      '- id: fs',
      "  name: '@deepseek-ai/dsh-tool-fs'",
      '- id: spawn',
      "  name: '@deepseek-ai/dsh-tool-subagent'",
      '  config:',
      '    provider: spawn',
      '    toolName: my_delegate',
      '    modelDiscovery: true',
      '- id: disabled-provider',
      "  name: '@deepseek-ai/dsh-tool-subagent'",
      '  disabled: true',
      '  config:',
      '    provider: unavailable',
      '    toolName: unavailable_delegate',
      '',
    ].join('\n')
    expect(computeStandardInventory(composition).tools).toEqual([
      'edit', 'list_subagent_models', 'my_delegate', 'read', 'read_image', 'write',
    ])
  })

  it('the recorded template digest matches the shipped template', () => {
    // Always-on half of the drift gate: the template is in this repository, so
    // its recorded digest is comparable on every platform, global dsh or not.
    // A mismatch means the copy changed and the inventory must be re-reviewed.
    const shipped = JSON.parse(readFileSync(inventoryPath, 'utf8'))
    const managed = computeStandardInventory(renderComposition(templateText, 'probe'))
    expect(managed.digest).toBe(shipped.templateDigest)
    expect(managed.tools).toEqual(shipped.tools)
    expect(shipped.dshVersion).toMatch(/^0\.2\.2-rc\.\d+$/)
  })

  // The official `standard` composition lives in the `preset-standard` row of
  // `@deepseek-ai/dsh-web-app` in 0.1.7. It is not a dependency of this bundle,
  // so the comparison runs wherever that bundle is installed — CI installs the
  // `dsh` CLI (which carries it) before the unit lane. A checkout whose `dsh`
  // is a different release SKIPS instead of failing: the recorded inventory is
  // the target release, and comparing it against another host's preset would
  // report a drift that does not exist. The always-on test below keeps that
  // skip honest by pinning the recorded version to the CLI pin in CI.
  const shippedRaw: unknown = JSON.parse(readFileSync(inventoryPath, 'utf8'))
  const shippedVersion = typeof shippedRaw === 'object' && shippedRaw !== null && 'dshVersion' in shippedRaw
    && typeof shippedRaw.dshVersion === 'string' ? shippedRaw.dshVersion : undefined

  it('records the host the repository is pinned to', () => {
    // Always-on: the version-specific comparison below may skip on a checkout
    // whose `dsh` is another release, but the recorded version itself must
    // always equal the CLI pin CI installs — otherwise a pin change could
    // silently disarm the digest gate.
    const ci = readFileSync(fileURLToPath(new URL('../../../.github/workflows/ci.yml', import.meta.url)), 'utf8')
    expect(ci).toContain(`npm install -g @deepseek-ai/dsh@${shippedVersion}`)
  })

  const official = officialComposition()
  const hostMatches = official !== undefined && shippedVersion !== undefined && official.version === shippedVersion
  describe.skipIf(!hostMatches)(`against the installed official standard preset row (dsh ${official?.version ?? 'absent'})`, () => {
    // `skipIf` still collects this callback, so the comparison input must stay
    // lazy: a host whose official preset moved (0.3 renamed the file) has no
    // rows to compute and every case below is skipped.
    const officialInventory = official === undefined ? undefined : computeStandardInventory(official.rows)
    const managed = computeStandardInventory(renderComposition(templateText, 'probe'))


    it('the shipped inventory matches the official rows and digest', () => {
      const shipped = JSON.parse(readFileSync(inventoryPath, 'utf8'))
      expect(officialInventory!.digest).toBe(shipped.standardDigest)
      expect(officialInventory!.rows).toEqual(shipped.rows)
    })

    it('removes only general delegation creation tools from the standard ABI', () => {
      // `list_subagent_models` is derived from the subagent row's discovery gate
      // (`modelDiscovery` in 0.2.2; it was `modelSelectionSettings` before), and
      // this copy drops that row entirely.
      const removed = officialInventory!.tools.filter((name) => !managed.tools.includes(name))
      expect(removed).toEqual([
        'list_subagent_models',
        ...FORBIDDEN_DELEGATION_TOOLS.filter((name) => officialInventory!.tools.includes(name)),
      ].sort())
    })

    it('every shared row keeps the official config shape, isolate and disabled gate', () => {
      // THE R1 GATE. The template is a copy of the official `standard`
      // composition, so a row this bundle does not deliberately touch must keep
      // the official config shape exactly. Comparing only derived TOOL NAMES (the
      // digest gate above) cannot see a dropped REQUIRED config field: removing
      // `prefix` from the `persona` row left the whole suite green while every
      // real profile failed with
      //   `preset "banbo" failed to mount: $.prefix missing required value`.
      const officialById = byId(officialInventory!.rows)
      const managedById = byId(managed.rows)

      // Rows this bundle deliberately drops from the copy. They cannot appear in
      // the shared set, so they are listed only to document the intent.
      const deliberatelyRemoved = new Set([
        'delegation',
        'tool-subagent',
        'tool-subagent-fork',
        'tool-subagent-codex',
        'tool-subagent-claude-code',
        'workflow-worker-thread',
        'tool-workflow',
        'tool-ralph',
        // 0.2.2 removed this row together with the `.../list-agents` subpath:
        // `list_agents` moved into `@deepseek-ai/dsh-tool-subagent-control`
        // itself, so the row disappears from both sides of the copy.
        'tool-subagent-list-agents',
      ])
      for (const id of deliberatelyRemoved) {
        expect(managedById.has(id), `${id} is deliberately removed and must stay removed`).toBe(false)
      }

      const shared = [...officialById.keys()].filter((id) => managedById.has(id))
      // The copy still shares most of the official rows today; a row the
      // official composition ADDED is the only kind of official-only entry this
      // gate tolerates. The vacuity guard, not a snapshot: if the template ever
      // stops being a copy this gate must fail loudly rather than compare
      // nothing.
      expect(shared.length, 'the template must still be a copy of standard').toBeGreaterThan(15)
      // Exactly the three rows this bundle adds. 0.2.2 dropped the official
      // `tool-subagent-list-agents` row (its `list_agents` tool moved into
      // `tool-subagent-control`), and this copy dropped it too, so keeping a
      // fourth managed-only row would mean carrying an unmountable subpath.
      expect(managedById.size - shared.length, 'only the 3 added rows may be ours alone').toBe(3)

      // Rows whose config this bundle EXTENDS on purpose. Each entry names the
      // exact extra key path, so a different drift in the same row still fails.
      //
      // `persona.suffix` used to be part of the official `standard` composition
      // (through 0.2.0-rc.2); 0.2.1 dropped it. This bundle keeps stating its own
      // working-directory line, which is a deliberate copy-level addition — the
      // required official key (`prefix`) must still be present verbatim.
      const deliberateExtras: Readonly<Record<string, readonly string[]>> = {
        persona: ['suffix'],
      }

      // Rows where this bundle DELIBERATELY keeps an official key at its
      // default instead of copying the value. Each entry names the exact key
      // path, so any other drift in the same row still fails.
      //
      // `tool-subagent-control.interrupt` became `false` in 0.2.2-rc.3's
      // `standard`, which makes `@deepseek-ai/dsh-tool-subagent-control` skip
      // the `interrupt_agent` registration entirely. This bundle keeps the
      // default `true`: stopping a child mid-run is part of the delegation
      // contract its README documents (`send_message` / `interrupt_agent` /
      // `list_agents`), so the key is omitted on purpose, not forgotten.
      const deliberateOmissions: Readonly<Record<string, readonly string[]>> = {
        'tool-subagent-control': ['interrupt'],
      }

      for (const id of shared) {
        const expected = officialById.get(id)!
        const actual = managedById.get(id)!
        const extras = deliberateExtras[id] ?? []
        const omissions = deliberateOmissions[id] ?? []
        expect(
          configKeyPaths(actual.config).filter((path) => !extras.includes(path)),
          `row ${id}: config shape drifted from official`,
        ).toEqual(configKeyPaths(expected.config).filter((path) => !omissions.includes(path)))
        expect(actual.isolate, `row ${id}: isolate drifted from official`).toEqual(expected.isolate)
        expect(actual.disabled, `row ${id}: disabled gate drifted from official`).toEqual(expected.disabled)
      }

      // The rows this bundle ADDS are its own business, but they must exist.
      for (const id of ['delegation-control', 'banbo-main-runtime', 'banbo-delegation']) {
        expect(managedById.has(id), `${id} is added by this bundle and must exist`).toBe(true)
      }
    })
  })
})

/* ----------------------------------------------------------- compilation --- */

describe('compilePresets — immutable ABI generation with a current pointer', () => {
  const options = (root: string, definitions: unknown[], extra: Record<string, unknown> = {}) => ({
    rootDir: root,
    definitions: new Map((definitions as Array<{ id: string }>).map((definition) => [definition.id, definition])),
    dshVersion: '0.2.2-rc.5',
    selfVersion: '0.0.0',
    ...extra,
  })

  it('publishes the ABI manifest and no preset directory any more', () => {
    const root = scratchDir()
    const result = compilePresets(options(root, [mainAgent('my-lead'), mainAgent('other')]) as never)
    // 0.1.5 wrote `presets/<id>/{agent.cordis.yml,preset.yml}` here. 0.1.7
    // declares a preset as a ROW (config.plugins), so the generation is the
    // published ABI alone and nothing in it can shadow a preset declaration.
    expect(readdirSync(result.generationDir).sort()).toEqual(GENERATION_CONTENTS)
    expect(abiAgentIds(result.generationDir)).toEqual(['my-lead', 'other'])
  })

  it('records the preset id each main agent claims, and none for a child-only agent', () => {
    const root = scratchDir()
    const result = compilePresets(options(root, [
      mainAgent('my-lead'),
      { id: 'helper', displayName: 'h', description: 'd', allowedChildren: [], child: {} },
    ]) as never)
    const abi = JSON.parse(readFileSync(join(result.generationDir, 'abi.json'), 'utf8')) as {
      agents: Array<{ id: string, presetId?: string, hasMain: boolean }>
    }
    expect(abi.agents.map((agent) => [agent.id, agent.presetId, agent.hasMain])).toEqual([
      ['helper', undefined, false],
      ['my-lead', 'my-lead', true],
    ])
  })

  it('refuses two main agents claiming one preset id', () => {
    const root = scratchDir()
    let failure: (Error & { code?: string }) | undefined
    try {
      compilePresets(options(root, [
        mainAgent('first', { main: { presetId: 'shared' } }),
        mainAgent('second', { main: { presetId: 'shared' } }),
      ]) as never)
    } catch (error) {
      failure = error as Error & { code?: string }
    }
    // One preset identity addresses one agent; the 0.1.7 row model cannot see
    // this by scanning directories any more, so the claim check is the gate.
    expect(failure?.code).toBe('duplicate-preset-id')
    expect(failure?.message).toMatch(/both claim preset id "shared"/)
  })

  it('points `current` at the new generation', () => {
    const root = scratchDir()
    const result = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    expect(result.reused).toBe(false)
    const current = join(root, '.generated', 'current')
    expect(existsSync(current)).toBe(true)
    expect(resolve(dirname(current), readlinkSync(current))).toBe(resolve(result.generationDir))
    expect(readdirSync(current).sort()).toEqual(GENERATION_CONTENTS)
    expect(abiAgentIds(current)).toEqual(['my-lead'])
  })

  it('marks the generation complete and records the ABI manifest inside it', () => {
    const root = scratchDir()
    const result = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    expect(existsSync(join(result.generationDir, COMPLETE_MARKER))).toBe(true)
    const abi = JSON.parse(readFileSync(join(result.generationDir, 'abi.json'), 'utf8'))
    expect(abi.agents.map((agent: { id: string }) => agent.id)).toEqual(['my-lead'])
    expect(abi.agents[0].presetId).toBe('my-lead')
    expect(abi.agents[0].hasMain).toBe(true)
    expect(abi.agents[0].toolName).toBe('agent_my_lead')
    expect(abi.dshVersion).toBe('0.2.2-rc.5')
    // The marker names no preset count any more: presets are not compiled here.
    expect(JSON.parse(readFileSync(join(result.generationDir, COMPLETE_MARKER), 'utf8')))
      .not.toHaveProperty('presets')
  })

  it('reuses an existing generation for identical input without rewriting it', () => {
    const root = scratchDir()
    const first = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    const stamp = readFileSync(join(first.generationDir, COMPLETE_MARKER), 'utf8')
    const second = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    expect(second.reused).toBe(true)
    expect(second.generationDir).toBe(first.generationDir)
    expect(readFileSync(join(second.generationDir, COMPLETE_MARKER), 'utf8')).toBe(stamp)
  })

  it('cleans a crashed build\'s .partial- directory without touching the live generation', () => {
    // §14.3 item 14 asks for the "killed mid-write" kill point. Our own staging
    // directories are the only residue a crash can leave, and cleanup must
    // remove them while leaving the active generation and pointer intact.
    const root = scratchDir()
    const first = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    const generationsDir = join(root, '.generated', 'generations')
    const partial = join(generationsDir, `${PARTIAL_PREFIX}${first.generation}.99999.deadbeef`)
    mkdirSync(join(partial, 'residue', 'ghost'), { recursive: true })
    writeFileSync(join(partial, 'abi.json'), '{}')

    const second = compilePresets(options(root, [mainAgent('my-lead')]) as never)

    expect(existsSync(partial), 'the crashed staging directory must be cleaned').toBe(false)
    expect(second.reused).toBe(true)
    expect(existsSync(join(root, '.generated', 'current', COMPLETE_MARKER))).toBe(true)
    expect(readdirSync(join(root, '.generated', 'current')).sort()).toEqual(GENERATION_CONTENTS)
  })

  it('adopts a complete same-hash generation instead of deleting and rebuilding it', () => {
    // Two Host processes may compile one content hash at once. A COMPLETE
    // generation must always win over a peer's rebuild, because the name is a
    // hash of the payload (§8.6).
    const root = scratchDir()
    const first = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    const stamp = readFileSync(join(first.generationDir, COMPLETE_MARKER), 'utf8')
    rmSync(join(root, '.generated', 'current'), { force: true })

    const second = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    expect(second.reused).toBe(true)
    expect(second.generationDir).toBe(first.generationDir)
    expect(readFileSync(join(second.generationDir, COMPLETE_MARKER), 'utf8')).toBe(stamp)
  })

  it('still clears an INCOMPLETE same-named directory before rebuilding it', () => {
    // A same-named directory without our marker is not trusted: only that case
    // is removed, and it is rebuilt into a complete generation.
    const root = scratchDir()
    const first = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    rmSync(join(first.generationDir, COMPLETE_MARKER))

    const second = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    expect(second.reused).toBe(false)
    expect(existsSync(join(second.generationDir, COMPLETE_MARKER))).toBe(true)
    expect(abiAgentIds(second.generationDir)).toEqual(['my-lead'])
  })

  it('produces a different generation when the catalog changes', () => {    const root = scratchDir()
    const first = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    const second = compilePresets(options(root, [mainAgent('my-lead'), mainAgent('added')]) as never)
    expect(second.generation).not.toBe(first.generation)
    // The new generation is a complete mirror, not an incremental patch.
    expect(abiAgentIds(second.generationDir)).toEqual(['added', 'my-lead'])
  })

  it('a deleted main agent disappears from the next generation (§6.3)', () => {
    const root = scratchDir()
    compilePresets(options(root, [mainAgent('my-lead'), mainAgent('doomed')]) as never)
    const after = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    expect(abiAgentIds(after.generationDir)).toEqual(['my-lead'])
    expect(abiAgentIds(join(root, '.generated', 'current'))).toEqual(['my-lead'])
  })

  it('never activates a generation that lacks its completion marker', () => {
    const root = scratchDir()
    const first = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    // Simulate a crash between writing the payload and marking completion.
    const orphan = join(root, '.generated', 'generations', 'sha256-orphan')
    mkdirSync(join(orphan, 'residue', 'ghost'), { recursive: true })
    writeFileSync(join(orphan, 'abi.json'), '{}')
    const second = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    // The pointer still resolves to a complete generation, not the orphan.
    expect(existsSync(join(root, '.generated', 'current', COMPLETE_MARKER))).toBe(true)
    expect(abiAgentIds(join(root, '.generated', 'current'))).toEqual(['my-lead'])
    expect(second.generationDir).toBe(first.generationDir)
  })

  it('retains the current generation plus exactly one previous one', () => {
    const root = scratchDir()
    for (const agent of ['a', 'b', 'c', 'd']) {
      compilePresets(options(root, [mainAgent(agent)]) as never)
    }
    const generations = readdirSync(join(root, '.generated', 'generations'))
    expect(generations.length).toBe(2)
  })

  it('an empty catalog still produces a valid, activatable generation', () => {
    const root = scratchDir()
    const result = compilePresets(options(root, []) as never)
    expect(readdirSync(result.generationDir).sort()).toEqual(GENERATION_CONTENTS)
    expect(abiAgentIds(result.generationDir)).toEqual([])
    expect(existsSync(join(root, '.generated', 'current', COMPLETE_MARKER))).toBe(true)
  })

  it('does not follow or delete content it does not own', () => {
    const root = scratchDir()
    const foreign = join(root, '.generated', 'generations', 'not-ours')
    mkdirSync(foreign, { recursive: true })
    writeFileSync(join(foreign, 'keep-me'), 'x')
    compilePresets(options(root, [mainAgent('my-lead')]) as never)
    // No completion marker means it is not a generation this plugin manages;
    // cleanup must leave it alone.
    expect(existsSync(join(foreign, 'keep-me'))).toBe(true)
  })

  it('escapes a stale `current` symlink pointing outside .generated', () => {
    const root = scratchDir()
    const outside = scratchDir()
    mkdirSync(join(root, '.generated', 'generations'), { recursive: true })
    symlinkSync(outside, join(root, '.generated', 'current'))
    // Replacing the pointer must not touch whatever it used to name.
    expect(() => compilePresets(options(root, [mainAgent('my-lead')]) as never)).not.toThrow()
    expect(readdirSync(outside)).toEqual([])
  })

  it.skipIf(process.platform === 'win32')('activates through a directory symlink on POSIX (§8.7 step 1)', () => {
    const root = scratchDir()
    const compiled = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    const pointer = join(root, '.generated', 'current')
    expect(lstatSync(pointer).isSymbolicLink()).toBe(true)
    // The Host reads through the link, so it must resolve to real content.
    expect(abiAgentIds(pointer)).toEqual(['my-lead'])
    expect(readlinkSync(pointer)).toBe(relative(join(root, '.generated'), compiled.generationDir))

    // Replacing the pointer is still the one atomic rename: the target stays a
    // relative symlink, the generation it replaced is left for rollback, and no
    // parked pointer exists. (That the replace is ONE rename is pinned by the
    // `installPointerLink` describe below.)
    const replaced = compilePresets(options(root, [mainAgent('my-lead'), mainAgent('added')]) as never)
    expect(replaced.generation).not.toBe(compiled.generation)
    expect(lstatSync(pointer).isSymbolicLink()).toBe(true)
    expect(readlinkSync(pointer)).toBe(relative(join(root, '.generated'), replaced.generationDir))
    expect(abiAgentIds(pointer)).toEqual(['added', 'my-lead'])
    expect(existsSync(join(compiled.generationDir, COMPLETE_MARKER))).toBe(true)
    expect(parkedPointers(root)).toEqual([])
  })

  // Runs only on the Windows CI runner: macOS/Linux cannot exercise the junction
  // branch, so a skip here is honest rather than a false green.
  it.skipIf(process.platform !== 'win32')('activates through a link the Host can read on Windows (§8.7 step 2)', () => {
    const root = scratchDir()
    const compiled = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    const pointer = join(root, '.generated', 'current')
    // Windows reports a junction as a symlink reparse point.
    expect(lstatSync(pointer).isSymbolicLink()).toBe(true)
    expect(abiAgentIds(pointer)).toEqual(['my-lead'])
    expect(compiled.reused).toBe(false)
    // A second compile of the same content must reuse it through the link.
    expect(compilePresets(options(root, [mainAgent('my-lead')]) as never).reused).toBe(true)

    // The REPLACE path — the case this job failed on. A junction cannot be
    // renamed over, so installing a NEW pointer has to park the live one,
    // install the staged one, and drop the parked link; the pointer must end up
    // naming the new generation and the Host must read it.
    const replaced = compilePresets(options(root, [mainAgent('my-lead'), mainAgent('added')]) as never)
    expect(replaced.generation).not.toBe(compiled.generation)
    expect(lstatSync(pointer).isSymbolicLink()).toBe(true)
    expect(abiAgentIds(pointer)).toEqual(['added', 'my-lead'])
    expect(readCurrentGeneration(root)).toBe(resolve(replaced.generationDir))
    // The generation the pointer replaced survives for rollback, and the swap
    // left nothing parked behind.
    expect(existsSync(join(compiled.generationDir, COMPLETE_MARKER))).toBe(true)
    expect(parkedPointers(root)).toEqual([])
  })

  it('keeps the previous generation live when the staged pointer cannot be installed (§8.7)', () => {
    // The swap's dangerous window: the live pointer is parked and the install
    // that should follow cannot happen. A missing staging link is the one
    // install failure a healthy filesystem produces on every platform; Windows
    // CI's EPERM on a junction is the platform-gated case above. Either way the
    // pointer must name the previous generation again and leave nothing parked.
    const root = scratchDir()
    const first = compilePresets(options(root, [mainAgent('my-lead')]) as never)
    const pointer = join(root, '.generated', 'current')

    expect(() => installPointerLink(join(root, '.generated', '.current.gone'), pointer)).toThrow(
      /moved back|ABSENT|preserved/,
    )

    expect(readCurrentGeneration(root)).toBe(resolve(first.generationDir))
    expect(lstatSync(pointer).isSymbolicLink()).toBe(true)
    expect(abiAgentIds(pointer)).toEqual(['my-lead'])
    expect(parkedPointers(root)).toEqual([])
  })

  it('never moves or deletes a real directory sitting at `current` (§8.6 startup rule 3)', () => {
    // Only a link this plugin could have created is a pointer. A real directory
    // at that name is not ours, so the rename failure stands and its contents
    // are left exactly as they were.
    const root = scratchDir()
    const pointer = join(root, '.generated', 'current')
    mkdirSync(pointer, { recursive: true })
    writeFileSync(join(pointer, 'keep-me'), 'x')

    expect(() => compilePresets(options(root, [mainAgent('my-lead')]) as never)).toThrow(/preserved/i)

    expect(readFileSync(join(pointer, 'keep-me'), 'utf8')).toBe('x')
    expect(parkedPointers(root)).toEqual([])
  })
})

/* ------------------------------------------------ the §8.7 replace ladder --- */

describe('installPointerLink — the replace ladder of §8.7', () => {
  afterEach(() => {
    vi.doUnmock('node:fs')
    vi.resetModules()
  })

  it.skipIf(process.platform === 'win32')('replaces `current` with ONE rename and never parks it on POSIX', async () => {
    const root = scratchDir()
    /** Every rename the module performs, in order. */
    const renames: Array<[string, string]> = []
    vi.doMock('node:fs', async (importOriginal) => {
      const fs = await importOriginal<typeof import('node:fs')>()
      return {
        ...fs,
        renameSync(source: string, destination: string) {
          renames.push([source, destination])
          return fs.renameSync(source, destination)
        },
      }
    })
    // The static import at the top of this file already instantiated the real
    // module, so the registry must be cleared for the mock to take effect.
    vi.resetModules()
    const { compilePresets: compile } = await import('../preset-compiler.js')
    const pointer = join(root, '.generated', 'current')
    const compileCatalog = (definitions: unknown[]) =>
      compile({
        rootDir: root,
        definitions: new Map((definitions as Array<{ id: string }>).map((definition) => [definition.id, definition])),
        dshVersion: '0.2.2-rc.5',
        selfVersion: '0.0.0',
      } as never)

    compileCatalog([mainAgent('my-lead')])
    compileCatalog([mainAgent('my-lead'), mainAgent('added')])

    // Two activations, each exactly one rename whose destination is `current`…
    expect(renames.filter(([, destination]) => destination === pointer)).toHaveLength(2)
    // …and `current` itself is never renamed away, i.e. never parked: the
    // POSIX path keeps the single atomic swap and does not use the fallback.
    expect(renames.filter(([source]) => source === pointer)).toEqual([])
    expect(parkedPointers(root)).toEqual([])
    expect(abiAgentIds(pointer)).toEqual(['added', 'my-lead'])
  })

  it('installs a new pointer where renaming one over a link is refused (the Windows path)', async () => {
    // `agents-windows` fails because Windows refuses to rename one directory
    // link over another — a junction is a directory reparse point, and
    // MoveFileEx's replace semantics do not cover directories. Simulating that
    // refusal (rename fails only when `current` already exists, exactly as a
    // junction behaves) exercises the swap on every platform instead of leaving
    // it verifiable only on the runner that needs it.
    const root = scratchDir()
    const pointer = join(root, '.generated', 'current')
    vi.doMock('node:fs', async (importOriginal) => {
      const fs = await importOriginal<typeof import('node:fs')>()
      const present = (path: string) => {
        try {
          fs.lstatSync(path)
          return true
        } catch {
          return false
        }
      }
      return {
        ...fs,
        renameSync(source: string, destination: string) {
          if (destination === pointer && present(pointer)) {
            throw Object.assign(new Error('rename-over-link unavailable'), { code: 'EPERM' })
          }
          return fs.renameSync(source, destination)
        },
      }
    })
    vi.resetModules()
    const { compilePresets: compile } = await import('../preset-compiler.js')
    const compileCatalog = (definitions: unknown[]) =>
      compile({
        rootDir: root,
        definitions: new Map((definitions as Array<{ id: string }>).map((definition) => [definition.id, definition])),
        dshVersion: '0.2.2-rc.5',
        selfVersion: '0.0.0',
      } as never)

    // The first activation creates the pointer, which the refusal does not block.
    const first = compileCatalog([mainAgent('my-lead')])
    expect(abiAgentIds(pointer)).toEqual(['my-lead'])

    // The second must replace it: park, install, drop the parked link.
    const second = compileCatalog([mainAgent('my-lead'), mainAgent('added')])
    expect(second.generation).not.toBe(first.generation)
    expect(lstatSync(pointer).isSymbolicLink()).toBe(true)
    expect(abiAgentIds(pointer)).toEqual(['added', 'my-lead'])
    expect(readCurrentGeneration(root)).toBe(resolve(second.generationDir))
    // The replaced generation survives for rollback and nothing stays parked.
    expect(existsSync(join(first.generationDir, COMPLETE_MARKER))).toBe(true)
    expect(parkedPointers(root)).toEqual([])
  })
})
