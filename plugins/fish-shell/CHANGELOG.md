# Changelog

All notable changes to `@banbolee/dsh-fish-shell` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.8.9] - 2026-12-14

This is a **patch** release (`0.8.8` → `0.8.9`) cut together with the agents
`0.4.9` fix.

### Changed

- No fish-side behaviour change: the executors, the persistent terminal surface
  and the bundled `terminal-tools` row are identical to `0.8.8`. The release
  exists so one dispatch publishes the four maintained bundles after `agents`
  fixed its DSH 0.3 tool-registry accessor.

## [0.8.8] - 2026-12-14

This is a **patch** release (`0.8.7` → `0.8.8`): the bundle stays verified on
`0.2.2-rc.5` and becomes installable on the `0.3.0-rc.1` DSH family.

### Changed

- Widened the `@deepseek-ai/*` dsh peers to `^0.2.2-rc.1 || ^0.3.0-rc.1` and
  added `engines.dsh: "^0.2.2-rc.1 || ^0.3.0-rc.1"`, so the `0.3` plugin
  compatibility gate no longer refuses the bundle. Cordis moves to `^4.1.0`
  (admits `4.2.0`).
- No behaviour change in the bundle itself: the fish executors, the persistent
  terminal surface and the bundled `terminal-tools` row are unchanged, and the
  exact development and bundled terminal pins stay `0.2.2-rc.5`.

## [0.8.7] - 2026-11-19

This is a **patch** release (`0.8.6` → `0.8.7`): the bundle now targets the
`0.2.2-rc.5` DSH family and the `0.20.2` TUI.

### Changed

- The `@deepseek-ai/*` dependency family moves to `0.2.2-rc.5` (dsh
  `0.2.2-rc.5`): exact development pins and the bundled
  `@deepseek-ai/dsh-tool-terminal@0.2.2-rc.5` baseline. The peer ranges stay at
  `^0.2.2-rc.1`, which already admits `rc.1` through `rc.5`, so one declaration
  still satisfies a profile on either host.
- The verified TUI moves to `@deepseek-harness-tui/dsh-tui@0.20.2`, the first
  release whose peers admit `0.2.2-rc.5` (`0.20.1` stops at `rc.3`).
- No behaviour change in the bundle itself: the fish executors, the persistent
  terminal surface and the bundled `terminal-tools` row are unchanged.

## [0.8.6] - 2026-11-17

This is a **patch** release (`0.8.5` → `0.8.6`): the bundle now targets the
`0.2.2-rc.3` DSH family and the `0.20.1` TUI.

### Changed

- The `@deepseek-ai/*` dependency family moves to `0.2.2-rc.3` (dsh
  `0.2.2-rc.3`): exact development pins and the bundled
  `@deepseek-ai/dsh-tool-terminal@0.2.2-rc.3` baseline. The peer ranges stay at
  `^0.2.2-rc.1`, which already admits `rc.1` through `rc.3`, so one declaration
  still satisfies a profile on either host.
- The verified TUI moves to `@deepseek-harness-tui/dsh-tui@0.20.1`, the first
  release whose peers admit `0.2.2-rc.3`.
- No behaviour change in the bundle itself: the fish executors, the persistent
  terminal surface and the bundled `terminal-tools` row are unchanged.

## [0.8.5] - 2026-11-09

### Changed

- Require DSH `0.2.2-rc.1` through `^0.2.2-rc.1` peers, exact development
  pins, and the bundled `@deepseek-ai/dsh-tool-terminal@0.2.2-rc.1` baseline.
- Preserve Cordis `~4.1.0` and Schemastery `~3.19.0` compatibility.
- Synchronize the English and Chinese support matrices with the new minimum.

## [0.8.4] - 2026-11-04

This is a **patch** release (`0.8.3` → `0.8.4`): the bundle now targets the
`0.2.1-rc.5` DSH family.

### Changed

- The `@deepseek-ai/*` dependency family moves to `0.2.1-rc.5` (dsh
  `0.2.1-rc.5`): the dev ranges are `^0.2.1-rc.5` and the bundled
  `@deepseek-ai/dsh-tool-terminal` pin is `0.2.1-rc.5`. The peer ranges stay at
  `^0.2.1-rc.2`, which already admits `0.2.1-rc.5`, so one declaration still
  satisfies a profile on either release.

## [0.8.2] - 2026-10-19

This is a **patch** release (`0.8.1` → `0.8.2`): the bundle now targets the
`0.2.1-rc.2` DSH family.

### Changed

- The `@deepseek-ai/*` dependency family moves to `0.2.1-rc.2` (dsh
  `0.2.1-rc.2`): the peer and dev ranges are `^0.2.1-rc.2`, and the bundled
  `@deepseek-ai/dsh-tool-terminal` pin is `0.2.1-rc.2`. `0.8.1` cannot be
  installed against a `0.2.1-rc.2` harness.
- The family's peer baseline moves with it: `@deepseek-ai/cordis` `~4.0.5` and
  `@deepseek-ai/schemastery` `~3.18.5`.
- The `terminal-tools` row now mounts
  `@banbolee/dsh-fish-shell/tool-terminal` instead of the bare
  `@deepseek-ai/dsh-tool-terminal`. dsh `0.2.1-rc.2` ships that package in the
  installation itself (through `@deepseek-ai/dsh-experimental-terminal-bundle`),
  and the profile-scope runtime resolution only records a name the installation
  does not already supply — so the bare name would have selected the harness copy
  and this bundle's own bundled copy would never have loaded. `tool-terminal.js`
  is the bundle's handle on the copy it ships and re-exports the same plugin
  surface.
- `terminal.js`'s inject list gains `workingDirectory`: `0.2.1-rc.2` moved the
  session working directory into its own service, and the inherited official
  `BashTerminalBackend.spawn()` resolves the child cwd through it.

### Removed

- `@deepseek-ai/dsh-invariants` is no longer a devDependency: upstream stopped
  publishing it after `0.2.0-rc.2` (every package's `lib/types/invariant.*` and
  its peer declaration were removed with it).

### Documentation

- README (both languages) names the `0.2.1-rc.2` family in the support matrix and
  explains the bundled-copy resolution; `THIRD-PARTY-NOTICES.md` follows the
  bundled pin.

## [0.8.1] - 2026-10-14

This is a **patch** release (`0.8.0` → `0.8.1`): the bundle now targets the
`0.2.0-rc.2` DSH family, with no behavioural change of its own.

### Changed

- The `@deepseek-ai/*` dependency family moves to `0.2.0-rc.2` (dsh
  `0.2.0-rc.2`): the peer and dev ranges are `^0.2.0-rc.2`, and the bundled
  `@deepseek-ai/dsh-tool-terminal` pin is `0.2.0-rc.2`. `0.8.0` cannot be
  installed against a `0.2.0-rc.2` harness.

### Documentation

- README (both languages) names the `0.2.0-rc.2` family in the support matrix;
  `THIRD-PARTY-NOTICES.md` follows the bundled pin.

## [0.8.0] - 2026-10-09

This is a **minor** release (`0.7.0` → `0.8.0`): a new capability, no breaking
change — the one-shot `fish` path is untouched.

### Added

- Interactive terminal sessions (L2): the bundle patch now appends a
  `fish-terminal-group` (`cordis:group` + `isolate: { terminals: true }`) that
  mounts the official `@deepseek-ai/dsh-terminal`, this bundle's `terminal.js`
  (the official `@deepseek-ai/dsh-terminal-bash` backend driven with fish argv,
  plus the harness home contract below), the official
  `@deepseek-ai/dsh-tool-terminal`, and this bundle's `terminal-tools` policy.
  The model gets six `terminal_*` tools — `terminal_open`, `terminal_send`,
  `terminal_read`, `terminal_signal`, `terminal_close`, `terminal_list` — a
  real fish PTY instead of only one-shot `fish -c`.
- **Harness home contract in interactive sessions.** `terminal.js` adds
  `DSH_HOME` — and `DSH_PROFILE` / `DSH_PROFILE_DIR` when the profile context
  carries them — to the PTY child environment, from the same `ctx.shellEnv`
  registry the one-shot `fish` tool reads. A `dsh` nested inside an interactive
  session now starts on the same harness home and plugin set out of the box;
  before this change it resolved the default `~/.dsh` and had to be pointed at
  the real home by hand (`env -u DSH_SESSION_ID … DSH_HOME=<home> dsh --profile
  <profile>`).
- The `terminalTools` switch (`terminal-tools.js`, exported as
  `@banbolee/dsh-fish-shell/terminal-tools`): `allow` (default) or `deny`
  (restrict the six explicitly enumerated tool names per agent).

### Changed

- `@deepseek-ai/dsh-tool-terminal@0.2.0-rc.1` now ships with the package: it is
  a `dependencies` + `bundledDependencies` entry, so packing requires the
  hoisted linker (`pnpm install --prod --config.node-linker=hoisted` →
  `pnpm pack --config.node-linker=hoisted`). An offline profile install
  resolves it from inside the tarball instead of the profile plane.
- `scripts/sync-to-profile.sh` now takes a `<profile>` argument and deploys the
  packed tarball (`dsh plugin --profile <profile> add -w <tgz> --offline
  --config.auto-install-peers=false`) instead of copying a hand-written list of
  source files.
- The L2 backend row keeps the official backend's configuration contract:
  `terminal.js` re-exports the official `Config` schema and reproduces the
  official configuration resolution and validation (per-dialect defaults,
  validation messages), so an empty `shellPath`/`shellArgs` gets the official
  defaults and an invalid value is rejected exactly as the official backend
  rejects it. `@deepseek-ai/dsh-pwsh-local`, which the pwsh dialect default
  resolves through, is declared as a peer dependency.
- A mounted home registry is the only source of the injected home facts: a
  failing `ctx.shellEnv.collect()` fails the spawn instead of silently falling
  back to the ambient `DSH_HOME`, and a fact the registry does not declare is
  left undeclared rather than borrowed from another source. The public
  `dsh-home-paths` / `profileContext` fallback applies only when no registry is
  mounted at all.

### Documentation

- README (both languages): support matrix, security model, expanded Known
  Limitations and a troubleshooting section (`ERR_MODULE_NOT_FOUND`,
  `ERR_PNPM_NO_OFFLINE_TARBALL`).
- `THIRD-PARTY-NOTICES.md`: origin, version and license of every package
  bundled into the tarball.

### Unchanged

- The legacy one-shot surface keeps its exact code path: `index.js`, `tool.js`,
  `persistent.js` and `terminal-fish.js` are untouched, and so are the
  host-plane patch rows (`bash-sandbox`/`tool-bash` disabled;
  `fish-shell`/`tool-fish`/`fish-preset-policy` inserted).
