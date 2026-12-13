# CLAUDE.md

This file provides quick-reference guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **For detailed information**, see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) - the comprehensive development guide.

## Project Overview

Deneb is a custom Power BI visual that enables declarative visualization using Vega and Vega-Lite languages. It's an npm workspaces monorepo using Turbo for orchestration and a custom Webpack 5 build system.

**Key Technologies:** React 19, Vega 6.4, Vega-Lite 6.5, Monaco Editor, Fluent UI, Zustand, TypeScript 5.6, Webpack 5, Power BI Visuals API 5.11

## Common Commands

### Development

```bash
npm run dev                          # Start all package watchers + webpack dev server (https://localhost:8080)
npm run webpack:build -w @deneb-viz/deneb   # One-off dev build without server
```

### Testing & Linting

```bash
npm run test                         # Run all tests across packages (Vitest)
npm run test:watch                   # Watch mode for tests
npm run eslint                       # Lint all packages + root
npm run prettier-check               # Check code formatting
npm run prettier-format              # Auto-format code
```

### Production Packaging

```bash
npm run package                      # Certified build for AppSource (validates config first)
npm run package-standalone           # Developer build with external URIs enabled
npm run package-alpha                # Alpha channel build
npm run package-beta                 # Beta channel build
npm run webpack:analyze              # Generate bundle size analysis (webpack.statistics.html)
```

### Utilities

```bash
npm run validate-config-for-commit   # Validate .env flags for certification (critical before packaging)
npm run clean                        # Clean all build artifacts
npm run sync-packages                # Sync package versions across monorepo
```

### First-Time Setup

Requires Node `^22.18.0 || ^24.11.0 || >=26.0.0` (declared in the root `engines` field).

```bash
npm install       # Install dependencies
npm run dev       # Start development (clears .tmp/, builds packages, primes assets, starts server)
```

> **Details**: See [First-time setup](doc/DEVELOPMENT.md#first-time-setup) in DEVELOPMENT.md

## High-Level Architecture

### Monorepo Structure

**Root (`@deneb-viz/monorepo`):** Workspace root; orchestrates builds via Turbo and delegates visual-specific scripts to `apps/deneb`

**Workspace Packages (`packages/`):**

- **app-core** - Viewer core: provider, viewer, store, platform contract, template import (React components, Zustand state)
- **powerbi-host** - The Power BI host layer: `VisualKernel` lifecycle, the visual store, host libraries, generic status pieces and dev overlays; depends on app-core, never on the editor
- **editor** - The advanced editor (Monaco, command bar, debug area, settings pane, catalog, export), composed on top of app-core; depends on app-core, never the reverse
- **vega-runtime** - Vega/Vega-Lite runtime integration, spec processing, and compilation
- **vega-react** - React hooks and context for Vega embedding (useVegaEmbed, VegaViewProvider)
- **powerbi-compat** - Power BI API compatibility layer (**SINGLETON** - see below)
- **data-core** - Dataset field management and value processing; includes the support field processing engine (types, plan builder, row builder, default provider)
- **json-processing** - JSON spec processing and field tracking
- **configuration** - Configuration and feature flags
- **template-usermeta** - Template metadata handling
- **utils** - Shared utilities (logging, crypto, etc.)
- **eslint-config**, **typescript-config** - Shared tooling configs

**Apps (`apps/`):**

- **deneb** - Main Power BI custom visual
    - Entry: [apps/deneb/src/index.ts](apps/deneb/src/index.ts) exports `Deneb` class implementing `IVisual`
    - Visual GUID: `deneb7E15AEF80B9E4D4F8E12924291ECE89A`
    - Integrates all workspace packages into final `.pbiviz` bundle
- **viewer** - Deneb Runtime, a viewer-only build of Deneb: imports Deneb templates and renders them without the editor, with its settings in Power BI's format pane. Package it with `npm run package -w @deneb-viz/viewer`; its version tracks Deneb's
- **web-client-sample** - Vite-based web integration sample

**Documented Solutions (`docs/solutions/`):** Past problems diagnosed and solved, organized by category with YAML frontmatter (`module`, `tags`, `problem_type`). Relevant when debugging or implementing in documented areas.

### app-core Layering

`@deneb-viz/app-core` and `@deneb-viz/editor` follow the same strict layered model: `app/ → features/ → components/ → lib/ → state/context/i18n/catalog`. Cross-feature imports and upward imports are rejected by `eslint-plugin-boundaries`, configured through the shared factory in [packages/eslint-config/boundaries.js](packages/eslint-config/boundaries.js), and gated by a vitest canary (`src/__tests__/architecture-boundaries.test.ts`) in each package. Full details — including the per-layer dependency matrix and a decision guide for where new code goes — live in [packages/app-core/ARCHITECTURE.md](packages/app-core/ARCHITECTURE.md). The editor depends on app-core and never the reverse; a reachability canary in app-core and a dependency-direction canary in the visual enforce it.

### Critical: Singleton Package Pattern

`@deneb-viz/powerbi-compat` MUST remain a singleton to maintain shared runtime state:

- Packages consuming it declare it as `peerDependency` (not `dependency`)
- Never bundle it: list it under `deps.neverBundle` in tsdown configs
- The `apps/deneb` visual provides the single runtime instance
- Uses TypeScript compiler (tsc) instead of tsdown to inline const enums from `powerbi-visuals-api`

`@deneb-viz/powerbi-host` is the contrast: powerbi-compat is a peer singleton, whereas powerbi-host is an ordinary devDependency of the visual. It holds no runtime state that has to be shared with other packages, so it is not a peer singleton.

**When adding dependencies on `@deneb-viz/powerbi-compat`:**

1. Add to `peerDependencies` in consuming package's package.json
2. Add it (and its subpath regex) to `deps.neverBundle` in the consuming package's tsdown.config.ts
3. Never bundle it - let the `apps/deneb` visual provide the singleton instance

### Compilation Architecture

The spec compilation flow in `@deneb-viz/vega-runtime` and `@deneb-viz/app-core`:

```
User Spec (JSONC) → parseSpec() → Signal migration (pbiContainer→denebContainer)
    ↓
Parsed spec → patchVegaSpec/patchVegaLiteSpec → Config patching
    ↓
Compiled template (reusable) → patchSpecWithData() → Final spec with dataset
    ↓
buildEmbedOptions() → useVegaEmbed() → vegaEmbed() → Vega View
```

**Key modules:**

- `vega-runtime/spec-processing` - Parsing, patching, validation
- `vega-runtime/compilation` - Orchestrates spec compilation
- `vega-react/hooks` - useVegaEmbed, useVegaView for React integration
- `app-core/state/compilation` - Zustand slice for compilation state

**Legacy signal migration:** Specs using `pbiContainerWidth`/`pbiContainerHeight` are automatically migrated to `denebContainer.width`/`denebContainer.height` with deprecation warnings.

### Data Flow

```
Power BI DataView → update() → Categorical data extraction → Dataset mapping
    ↓
supportFieldConfiguration → buildProcessingPlan() → per-row buildDataRow()
    (flags resolved once; platform values injected via SupportFieldValueProvider)
    ↓
Dataset passed to Vega view (via compilation API)
    ↓
Vega signals → Visual state (Zustand) → Power BI host (selections/cross-filters)
    ↓
React UI (Fluent UI components) + Vega canvas rendering
```

### State Management

**Visual State ([packages/powerbi-host/src/state/state.ts](packages/powerbi-host/src/state/state.ts)):** Zustand-based with slices

- `dataset` - Data and field state
- `host` - Power BI host integration
- `interactivity` - Selection/filtering state
- `interface` - UI state
- `settings` - Visual settings/properties
- `updates` - Visual update tracking

**App-Core State:** Separate store in `@deneb-viz/app-core` for reusable components

### Support Field Configuration

Per-field configuration of which support fields (`__highlight__`, `__format__`, `__formatted__`) are generated during dataset mapping.

- **Storage:** `supportFieldConfiguration` object within the `stateManagement` property (alongside viewport dimensions), synced via the project slice in `@deneb-viz/app-core`
- **Processing plan pattern:** `buildProcessingPlan()` resolves all flags once before the row loop; `buildDataRow()` executes the plan per row — avoids repeated flag evaluation at scale
- **Platform abstraction:** `SupportFieldValueProvider` (in `@deneb-viz/data-core`) is injected at the call site; allows platform-specific implementations (e.g. Power BI format strings) without coupling `data-core` to the host
- **Legacy migration:** On first load of a pre-2.0 spec, legacy defaults are stamped into `stateManagement` so existing specs continue to behave as before
- **UI:** Dataset accordion item in the Settings pane (`@deneb-viz/app-core`)
- **Full API docs:** [`packages/data-core/doc/support-fields.md`](packages/data-core/doc/support-fields.md)

### Format Pane

Both editions show the same cards in Power BI's format pane, after one card of their own: Deneb's editor card, and Deneb Runtime's template card.

- **Composition:** `HostSettingsModel` (`@deneb-viz/powerbi-host`) lists the shared cards in `genericCards`. Each edition's model sets `cards` to its own card followed by `...genericCards`, and nothing else. A test in each app checks that everything after its own card equals what the host model builds.
- **Shown:** Interactivity, Rendered visual and Data limit. The settings pane in Deneb's editor changes the same saved properties as the Interactivity card and the Rendered visual card's Rendering group.
- **Never shown:** the `vega`, `stateManagement` and `developer` cards hide themselves. They stay listed because only a listed card is populated from the saved properties, and shared code reads the spec, config, provider and internal state from them. Read their saved values from a PBIP project. They have no labels: a string for a card that is never shown would be sent for translation and never displayed.
- **A setting stored on another object:** a card can show a setting that is stored on a different capabilities object, through `onObject` (`slice-on-object.ts`). The property stays where capabilities declare it.
- **Reset:** a card's "Reset to default" reverts every slice in its visible groups, hidden slices included. Keep the spec and internal state off any card an author can reset.

### Bindings Pane

Signals and Vega-Lite parameters with an input `bind` get controls that Deneb renders itself. Vega's own binding form is switched off.

- **Compile time:** `parseSpec` records the bound signals on `ParsedSpec.boundSignals`. `bind` is only legal on top-level signals, so this is a flat list; for Vega-Lite it comes from the compiled Vega. Each binding is a sanitised copy: a spec is free-form JSON, and the controls pass `name`, `options` and `labels` to components that would act on an object or throw on a non-array.
- **Embed time:** `VegaEmbed` passes `patchCompiledSpecForBindings` as vega-embed's `patch` option. It sets `config.events.bind` to `'none'` and records which bound signals the spec was built from. It must stay a module-level constant: `useVegaEmbed` re-embeds when an option's identity changes.
- **After each embed:** `handleEmbed` calls `bindEmbeddedView` before the new view's first frame is painted. It ties the view to the bound signals it was built from and writes the held values to it. Held values are written after the view's first run and never seeded into the spec: Vega skips signal-triggered handlers on a first run, so a seeded Vega-Lite selection would show one value in its control and filter by another.
- **Runtime:** `attachBoundSignals` (`@deneb-viz/vega-runtime/view`) connects the controls to the view through the View API. Signal listeners report every change. Each write sets its signal at the start of a run (a `runAsync` prerun), which is how Vega's own binding writes; a signal set directly while a run is paused on a data load can be lost. After a write, if the room the drawn content needs has changed, the view's autosize layout is recomputed (`view.resize()`) until the content fits, because Vega does not revisit a layout when a signal changes what is drawn. A view of fixed size refits inside it; a view on `pad` grows or shrinks. Held values live in the `bindings` slice, tagged with the definition they were captured under, so they survive every view rebuild and reset when the author changes the signal.
- **Layout:** the pane is a sibling of the measured scroll container, never a descendant. An inline pane therefore shrinks the box `denebContainer` is measured from, and a floating pane overlays the chart and takes no space. The pane is always the second child: `orient` moves it with the flex direction, so that changing its edge does not rebuild the chart. When a chart that sets its own size is smaller than its space, an expanded inline pane on the bottom or right edge is moved back to sit directly after the chart, as Vega's own form did (`getPaneOffset`, applied by `usePaneOffset`). The move is a transform, so the measured box, and with it the chart's size, never depends on where the pane is drawn; anything that changed the layout instead would feed back into `denebContainer`. Such a pane is hidden (`visibility`, so it keeps its space) until there is a chart in the space to measure, rather than drawn on its edge and then moved. Only a missing chart keeps it waiting: a chart of zero size is measured like any other, because the pane's own controls may be what gives the chart its size. Two timing rules keep it from jumping, both found in Power BI Desktop and not in the web sample, where everything settles within one frame: it measures against the scroll container's host, not the measured container, because the scrollbars create their viewport in a deferred set-up that can finish seconds after the chart is drawn; and it finds the chart in the DOM with a mutation observer and a resize observer, committing with `flushSync`, because the view in React state can arrive after the browser has painted the chart. To check such timing in a browser, throttle the CPU and sample after each paint (a message posted from `requestAnimationFrame`): a sample taken inside `requestAnimationFrame` runs before that frame's resize observers and can record a state that is never painted.
- **Rows:** each signal has a row of its own, and every control is named by a Fluent `Field` label. On the top or bottom edge the label sits beside its control, which lines the labels up in one column and the controls in another; on the left or right edge it sits above. `binding-control.tsx` takes back the space Fluent puts around a checkbox and a radio button, so that every control starts on the same line and every row is the same height. Check those slot classes when Fluent is upgraded.
- **Control rules:** `binding-controls.ts` reproduces Vega's `bind.js`. Check it when Vega is upgraded.
- **Layout rules:** `getRoomNeeded` in `layout-fit.ts` measures room the way `layoutGroup` in `vega-view-transforms` does. Check it when Vega is upgraded.
- **Settings:** the pane is placed and styled by the `deneb.bindings` key of the config document (`orient`, `float`, `collapsible`, `collapsed`, `maxSize`, and six style properties). `maxSize` is the most of the visual the pane takes, as a share greater than 0 and no more than 1: of the height on the top or bottom edge, and of the width on the left or right. `parseSpec` reads the key into `ParsedSpec.bindingsSettings` and removes the `deneb` key before the config reaches schema validation or Vega. A spec's own `config` can carry the key too: it is read and removed in the same way, and its settings win over the config document's, setting by setting, as a spec's own config does for other keys. An invalid value falls back to its default with a warning.
- **Settings are untrusted text:** a font family and a colour are written into a stylesheet rule that Fluent's provider builds as a string. `bindings-settings.ts` therefore never passes a font family on as written: it rebuilds the list from names it has checked. It lets a colour through only when it is a hex value, a name, or one colour function with plain arguments. Hold any new text setting to the same standard.
- **Config editor:** `deneb-config-schema.ts` in the editor package describes the `deneb` key for completion, hover and underlines in the Config editor, and in a spec's own `config` in the Spec editor. It describes what `extractBindingsSettings` accepts, so a setting added to one needs adding to the other. The key is added to Vega-Lite's one `Config` definition, and the config schema puts that `Config` at its root beside the spec schema's own `definitions` object: Monaco's JSON language service resolves a `$ref` by writing its target into the schema in place, so two schemas that share definitions must resolve every reference to the same object. Sharing is safe while every `$ref` points into `definitions`; a test checks that the Vega-Lite schema still does when Vega-Lite is upgraded.
- **Collapsed state:** the `collapsed` setting gives the starting state, and the reader's choice overrides it. The compile handler clears the choice when `collapsed` or `collapsible` changes.
- **Colours on the pane:** the `color` setting replaces theme tokens that Fluent also uses for the text inside a dropdown and a text input, and those fields keep their own light background. `BINDINGS_FIELD_STYLE` resets the token on each field so that its text stays readable.

### Dataset Facts Signal

Every spec gets a `denebData` signal (a param in Vega-Lite) that describes each dataset as the host delivered it, before any transform in the spec. It has one entry today, `denebData.dataset`, with `isTruncated`, `rowCount` and `exceedsSafeRowLimit`.

- **Declared at parse time:** `patchVegaSpec` and `patchVegaLiteSpec` add it with the facts of an empty, complete dataset. `parseSpec` runs Vega's parser, which rejects an expression that reads an unknown signal, so the signal has to exist before a view does.
- **The author's own wins:** a spec that defines a top-level `denebData` signal keeps it, and so does a Vega-Lite spec with a param of that name in any view (`definesDenebData`). Vega-Lite can compile a nested view's param into a top-level signal, so adding Deneb's beside it would give the compiled spec two signals of one name. `ParsedSpec.patchedDenebData` records whether Deneb added the signal, by comparing the spec as written with the patched spec. Deneb never writes to one it did not add.
- **Set with the rows:** a new view gets the facts in `VegaEmbed`'s spec memo, in the step that calls `patchSpecWithData`. An update in place writes the rows and the facts together, as the run that applies them starts (`performIncrementalUpdate`). Anything written before the run is requested could be picked up by an earlier run that is still waiting, which would draw new rows with old facts.
- **`rowCount`:** the length of the values the viewer holds. The host does not send it.
- **`isTruncated`:** Power BI sets `metadata.segment` on a data view that is one window of a larger result (`isDataViewTruncated`). That covers a full window with more rows behind it, and a fetch that Power BI declines to continue. A window that holds every row is not truncated, however many rows it has.
- **Stored only with rows:** `setDataset` is the one thing that writes the flag in the visual store. The branch that keeps the rows Deneb holds (`handleRecoverInterruptedFetch`) does not call it, because Power BI can re-send a first window marked as partial while the store holds the full set.
- **`exceedsSafeRowLimit`:** true when the viewer holds more rows than Power BI supplies in one request, which is the most a spec can count on. Those rows arrive only because Deneb asked for more, and an export to PDF or PowerPoint may be captured before they do, so a spec can use the flag to warn on screen. A dataset that fills the limit exactly took one request and is not over it. With `isTruncated` it gives each warning one flag: rows are missing here, or an export may show fewer than the screen.
- **Where the row limit comes from:** each app reads the window size from its own `capabilities.json` when it is built (`DATASET_ROW_LIMIT`) and passes it as `VisualKernelConfig.datasetRowLimit`. No number reaches a spec. The store sync works the flag out as it hands the rows to the viewer (`doesRowCountExceedLimit`), so it always agrees with `rowCount`, and the visual store does not hold it.
- **Travels in the dataset payload:** `TabularDatasetInput.isTruncated` and `exceedsSafeRowLimit` are optional, and a host that leaves one out gets `false`.
- **Slow-changing facts only:** Vega re-evaluates every expression that reads `denebData` when any entry changes. Anything that changes without new data arriving, such as selection state, stays out, and `denebContainer` stays a signal of its own because it changes on scroll and resize.
- **A view with no `dataset`:** Vega-Lite leaves out a data source that nothing uses, so a Vega-Lite spec with no marks yet, such as a new blank one, has a view with no `dataset`. The viewer gives such a view no new rows, but it still writes the facts to it (`writeDatasetFacts`), because the spec can read them.
- **When the Power BI API version is raised:** repeat the row count check in Desktop. Tables of 29,999, 30,000 and 30,001 rows should give `isTruncated` false, false and true. With **Override row limit** on, the same tables should give `exceedsSafeRowLimit` false, false and true.

### Build System Architecture

**Webpack 5 Custom Toolchain:**

- [apps/deneb/webpack.common.config.js](apps/deneb/webpack.common.config.js) - Shared base config
- [apps/deneb/webpack.dev.config.js](apps/deneb/webpack.dev.config.js) - Dev mode (optimized for speed)
- [apps/deneb/webpack.prod.config.js](apps/deneb/webpack.prod.config.js) - Production (optimized for certification)

**Key Points:**

- TypeScript inlines const enums at compile time (no runtime dependency on powerbi-visuals-api)
- Dev: No source maps, incremental compilation, certification fix disabled → **~22s initial, ~1-2s rebuilds**
- Production: No source maps (not included in .pbiviz), certification fix enabled, type checking
- Turbo orchestrates package builds with dependency awareness

> **Details**: See [Webpack Architecture](docs/DEVELOPMENT.md#4-webpack-architecture) and [WEBPACK-OPTIMIZATIONS.md](docs/WEBPACK-OPTIMIZATIONS.md)

### Power BI Visual Integration

**Constructor (`VisualKernel` in [packages/powerbi-host/src/app/visual-kernel.ts](packages/powerbi-host/src/app/visual-kernel.ts); [apps/deneb/src/index.ts](apps/deneb/src/index.ts) is the thin `Deneb extends VisualKernel` entry):**

- Binds VisualHostServices singleton
- Initializes InteractivityManager
- Sets up Zustand stores
- Configures i18n with host locale
- Binds Vega extensibility services

**Update Method:**

- Handles dataView changes (categorical data processing)
- Manages dataset mapping and field tracking
- Triggers Vega view updates
- Handles cross-filtering and interactivity

**Visual Host Services:**

- Centralized access to Power BI host capabilities
- Selection, tooltip, theme integration, locale/formatting

## Feature Flags & Environment Configuration

**Feature Flags**: JSON-based in [apps/deneb/config/features.json](apps/deneb/config/features.json), imported via `FEATURES` from `apps/deneb/config/index.ts`

**Environment Variables** (.env - local only, NOT committed):

- `LOG_LEVEL` - 0 (None) to 51 (Timing)
- `ALLOW_EXTERNAL_URI` - false (certified) / true (standalone only)
- `ZUSTAND_DEV_TOOLS`, `PBIVIZ_DEV_MODE`, `PBIVIZ_DEV_OVERLAY` - dev toggles

**CRITICAL:** Run `npm run validate-config-for-commit` before packaging to ensure certification-safe values.

> **Details**: See [Feature Flags](doc/DEVELOPMENT.md#6-feature-flags) and [Logging](doc/DEVELOPMENT.md#7-logging--diagnostics) in DEVELOPMENT.md

## Packaging Modes

| Mode       | Command                      | certificationFix | External URIs |
| ---------- | ---------------------------- | ---------------- | ------------- |
| Certified  | `npm run package`            | ✓                | ✗             |
| Alpha      | `npm run package-alpha`      | ✓                | ✗             |
| Beta       | `npm run package-beta`       | ✓                | ✗             |
| Standalone | `npm run package-standalone` | ✗                | ✓             |

> **Details**: See [Production Packaging](doc/DEVELOPMENT.md#8-production-packaging) in DEVELOPMENT.md

## Development Workflow

**Branching model (read first):**

- **`main`** is the active development branch (single trunk). Base feature branches off it (`git checkout main && git pull && git checkout -b <type>/<short-name>`) and target it with PRs (`gh pr create --base main`).
- **`certification`** is the branch submitted to Microsoft, and the branch every AppSource release is cut from. Do not branch off it or target it for routine work — it is reserved for release cuts and genuine production hotfixes, which branch from it and are merged back into `main` after shipping. Reconcile with a **merge**, never a cherry-pick: the release tag must stay an ancestor of `main` or the next release's auto-changelog and compare link resolve against unrelated history.
- **Patch releases off `certification`.** Bump `pbiviz.json` `visual.version` only (the workspace root `package.json` has no version). Push the 4-part tag to get a certified artifact from `ci.yml`'s `submission` job, and dispatch the `Release` workflow with **Use workflow from: `certification`** — the workflow file's own paths come from the dispatch ref, and they differ between the 2.0.x layout (root) and `main` (`apps/deneb/`).
- **Commit scope for viewer-only work.** Commits that change only `apps/viewer` use the `viewer` scope (`feat(viewer): ...`). The `Release` workflow excludes that scope from Deneb's release notes, so shared-package changes keep their package scope, even when they serve both visuals.
- For re-signing or rewriting commits on a feature branch, target the actual fork point (e.g. `HEAD~N` for the last N commits on the branch).
- During large release cycles a separate `next` integration branch may be temporarily reinstated (as it was for 2.0). If `origin/next` exists and is ahead of `main`, check [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#2-local-development-workflow) for the active model before branching.

**Quick Start:**

1. `npm run dev` → clears `.tmp/`, builds packages, primes assets, starts watchers + dev server (~22s first build per session)
2. Open Power BI pointing to `https://localhost:8080/assets/visual.js`
3. Edit code → webpack auto-rebuilds (~1-2s) → page reloads

**Package Build Order**: Config → Utils/Data-core/PowerBI-compat → Vega-runtime/JSON-processing → Vega-react → App-core → Editor / PowerBI-host → apps/deneb

> **Details**: See [Local Development Workflow](doc/DEVELOPMENT.md#2-local-development-workflow) in DEVELOPMENT.md

## Important Constraints

**Bundle Size:** ~2MB max - use `npm run webpack:analyze` to inspect

**TypeScript Const Enums:** `powerbi-visuals-api` enums are inlined at compile time (no runtime dependency)

- `apps/deneb`: ts-loader with `transpileOnly=false` in production
- `@deneb-viz/powerbi-compat`: uses tsc (not tsdown) to preserve inlining

**Certification:** Validate with `npm run validate-config-for-commit` before packaging

- `ALLOW_EXTERNAL_URI=false`, `LOG_LEVEL=0`, all dev toggles off

**Persisted visual state (`stateManagement`):** Stores viewport dimensions and `supportFieldConfiguration` — the per-field flags controlling which support fields are generated. This property is part of the visual's persistent JSON and grows as new per-spec configuration is added.

Prefer readable and self-documenting code over elegant solutions even if it increases verbosity.

**Comments and test names describe current behaviour, not provenance.** Do not cite plan units (`U4`), requirement or acceptance IDs (`R9`, `AE3`), PR or phase numbers (`PR 1`, `Phase 2`), or `docs/plans` / `docs/brainstorms` paths in source comments, doc comments, or test names, and do not narrate what code "used to" do or where it was "moved from". Those are ledger items: the plan document and git history (with the `#issue` trailer on each commit) carry provenance, and code cites go stale the moment a plan is superseded. A comment earns its place by stating an invariant or a non-obvious constraint; a test name earns its place by naming the behaviour it pins.

## Troubleshooting

Common issues:

- **Constructor not firing** → Check `_DEBUG` suffix in apps/deneb/webpack.common.config.js
- **Slow rebuilds (>5s)** → Ensure `certificationFix: false` in dev mode
- **Visual doesn't load** → Restart `npm run dev` (it clears `.tmp/`, rebuilds packages, and re-primes on every start)
- **Type errors unnoticed** → Run `npm run package` or `npx tsc --noEmit`

## Known Workarounds

### Vega-Embed Actions Bug

vega-embed has a bug where `actions: false` doesn't prevent the `.has-actions` class from being applied, causing unwanted padding. The workaround requires spreading `actions: false` directly at the `vegaEmbed()` call site in `vega-react/src/hooks/use-vega-embed.ts`:

```typescript
vegaEmbed(ref.current, spec, { ...options, actions: false });
```

This is combined with CSS safety in `app-core/visual-viewer/components/vega-embed-styles.ts` (the `VEGA_EMBED_ROOT_STYLE` slot consumed by `vega-embed.tsx`):

```typescript
'& .vega-actions': { display: 'none !important' },
paddingRight: '0 !important'
```

Both layers are necessary - upstream configuration alone doesn't work due to vega-embed's internal option processing.

> **Full troubleshooting guide**: [DEVELOPMENT.md#10-troubleshooting--known-issues](doc/DEVELOPMENT.md#10-troubleshooting--known-issues)

## Additional Resources

- **Main Documentation:** https://deneb-viz.github.io/
- **Development Guide:** [doc/DEVELOPMENT.md](doc/DEVELOPMENT.md) (comprehensive webpack migration notes, troubleshooting)
- **Repository:** https://github.com/deneb-viz/deneb
