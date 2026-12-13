# Dataset Facts Signal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every spec can read `denebData.dataset.isTruncated` and `denebData.dataset.rowCount`, which describe the dataset as the host delivered it.

**Architecture:** The Power BI host works out whether the data view it is storing is only part of the result, and stores that flag in the same call as the rows. The flag travels to the viewer inside the dataset payload. The viewer declares a `denebData` signal when a spec is parsed and sets its value in the same step that gives a view its rows.

**Tech Stack:** TypeScript 5.6, Vega 6, Vega-Lite 6, Zustand, Vitest 4.

**Spec:** [docs/brainstorms/2026-12-07-dataset-metadata-signal-requirements.md](../brainstorms/2026-12-07-dataset-metadata-signal-requirements.md). Read it before starting. Requirement and example IDs below (R1, AE3) refer to it.

---

## Design

### What a spec author sees

A built-in signal (a param in Vega-Lite) named `denebData`, next to `denebContainer`:

```json
{ "dataset": { "isTruncated": false, "rowCount": 1200 } }
```

- `rowCount` is the number of rows the host delivered, whatever the spec's own transforms do.
- `isTruncated` is true when the host has more rows than it delivered.
- A spec that defines its own top-level `denebData` keeps it, and Deneb never writes to it.

### Decisions

- **One rule on the host.** A data view is truncated when Power BI sets `metadata.segment` on it. That is true for a full window with more rows behind it, and it is still true on the last data view of a fetch that Power BI then declines to continue. Both places that store rows use the same rule.
- **The flag is stored with the rows, never read later.** Only `setDataset` writes it. The branch that keeps the rows Deneb already holds does not call `setDataset`, so the flag stays with those rows (R13).
- **The flag travels in the dataset payload, not through the platform provider.** `updateDataset` already delivers the rows in one store write. Putting the flag in the same payload means the viewer can never hold rows from one delivery and a flag from another.
- **`rowCount` is not sent by the host.** It is the length of the values the viewer holds.
- **The signal is declared when the spec is parsed.** `parseSpec` runs Vega's parser, which rejects an expression that reads an unknown signal. So `denebData` is added by `patchVegaSpec` and `patchVegaLiteSpec` with the facts of an empty, complete dataset, the same way `denebContainer` is added.
- **The value is set in the step that supplies the rows.** For a new view that is the spec memo in `VegaEmbed`, beside `patchSpecWithData`. For an update in place it is the start of the run that applies the new values.
- **`ParsedSpec.patchedDenebData` records who owns the signal.** After patching, a spec has a `denebData` entry either way, so parse time is the only point where ownership can be observed. `patchedDimensions` already works like this.
- **Template export and import need no change.** No field name appears in the signal, and the field tracking patterns only match names that follow `datum`.
- **The editor's Signals pane needs no change.** It lists every signal in the view.

### Not in this plan

- **Any other fact**, including whether a cross-highlight is active and facts about fields.
- **The row limit as a number**, and supplementary datasets.
- **Author documentation on the documentation site.** It lives in another repository.

### Added after the plan was written

Reviews of the tasks changed the following. The task text below is as it was executed, so where it differs from this list, this list is right.

- **A Vega-Lite param of that name in any view counts as the author's.** The plan only looked at the top level. Vega-Lite can compile a nested view's param into a top-level signal, so a layer's own `denebData` param beside Deneb's gave the compiled spec two signals of one name, which Vega rejects. `definesDenebData` now looks at the params of every nested view.
- **Ownership is observed, not decided twice.** `parseSpec` sets `patchedDenebData` by comparing the spec as written with the patched spec, so the flag follows what the patchers did.
- **`definesDenebData` accepts any JSON value** and returns false for one that is not an object. `DEFAULT_DENEB_DATASET_FACTS` is private to its module.
- **An update in place writes the rows and the facts at one point,** as the run starts. The plan wrote the rows before asking for the run, and a run already waiting could have drawn new rows with old facts. A failure to write the rows now reaches the re-compile fallback when the run settles, because Vega reports a throw at that point through `view.error`.
- **A data view marked as partial stays truncated when mapping stores no rows.** The flag is read from the data view, not from what mapping produced. A test pins it.
- **The wiring tests are tighter.** They fail if the ownership check is dropped, if the facts are set on a spec without its rows, or if the flag is worked out and not used.
- **A third fact, `exceedsSafeRowLimit`.** Asked for on #813 after the first two were built. It is true when the viewer holds more rows than Power BI supplies in one request. Such rows arrive only with **Override row limit** on, and an export to PDF or PowerPoint may be captured before they do, so a spec can warn on screen. It was first built as `exceedsRowLimit` and renamed twice after the reporter's comments on the name: to `mayTruncateOnExport`, and then to `exceedsSafeRowLimit`. It was built test-first and not as a numbered task:
    - Each app reads the window size from its own `capabilities.json` when it is built (`DATASET_ROW_LIMIT` in `lib/application/constants.ts`) and passes it to the kernel as `VisualKernelConfig.datasetRowLimit`. No number reaches a spec, so "the row limit as a number" stays out, as listed above.
    - The store sync works the flag out as it hands the rows to the viewer (`doesRowCountExceedLimit` in `data-view.ts`). The visual store does not hold it, and the kernel's two `setDataset` calls are unchanged. Working it out from the rows being handed over means it cannot disagree with `rowCount`.
    - From there it travels as `isTruncated` does: `TabularDatasetInput.exceedsSafeRowLimit` (optional), the viewer's dataset slice, and the facts written by `VegaEmbed` and `VisualViewer`.
    - The signal's value is now `{ "dataset": { "exceedsSafeRowLimit": false, "isTruncated": false, "rowCount": 1200 } }`.
- **A view with no `dataset` still gets the facts.** The plan left this out as a known limit, on the reasoning that such a view draws no host rows. The first test in Desktop showed that the blank Vega-Lite spec is such a view: Vega-Lite leaves out a data source that nothing uses, so its facts never changed until the editor was reopened. The viewer now writes the facts on that path too (`writeDatasetFacts`). Checked in a browser with the web sample, for a rebuilt view and for an update in place, with the editor's Signals pane left open.

Corrections to the plan's own instructions:

- **Prettier:** run it on the files a task changes. The folder commands in Tasks 1, 2, 4 and 5 reformat files that are not prettier-clean on `main`.
- **Type-check:** `npm run typecheck -w @deneb-viz/app-core` reports one error that is already on `main`. The two steps that run it now say so.
- **Two snippets** in Task 2 had a stray `;` added by a formatter. They are now marked as plain text.

---

## Before you start

**Branch.** Create `feat/813-dataset-facts-signal` from an up-to-date `main`.

**Run commands from `/C/Repos/deneb`, with an upper-case drive letter.** Vitest fails from `c:\Repos\deneb`.

**Build order matters.** app-core consumes `@deneb-viz/vega-runtime` and `@deneb-viz/data-core` from their built `dist`, and powerbi-host consumes app-core the same way. The tasks say when to build.

**Running one test file.** This form runs without coverage:

```bash
npm exec -w @deneb-viz/vega-runtime -- vitest run src/lib/signals/__tests__/deneb-data.test.ts
```

Files under `packages/vega-runtime/src/lib/spec-processing/` must stay at or above 90% coverage for lines, functions, branches and statements.

**app-core has no component render tests.** Its Vitest runs in node. Logic goes in plain functions that are tested directly, and the wiring of a component is locked by a test that reads the component's source.

**Code rules from `CLAUDE.md`.** Comments and test names describe what the code does now. Do not mention this plan, task numbers, requirement IDs, pull requests or the spec in code or test names.

**Formatting.** After editing, run `npx prettier --write` on the files you changed.

**Commits.** Conventional Commits with a package scope and the issue number, as in the steps below.

---

## File structure

| File                                                                        | Change | Responsibility                                                                             |
| --------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------ |
| `packages/vega-runtime/src/lib/signals/deneb-data.ts`                       | Create | The signal's name, value shape, and the functions that build it, find it and set its value |
| `packages/vega-runtime/src/lib/signals/index.ts`                            | Modify | Export the above                                                                           |
| `packages/vega-runtime/src/lib/spec-processing/patch-vega.ts`               | Modify | Declare the signal in a Vega spec                                                          |
| `packages/vega-runtime/src/lib/spec-processing/patch-vega-lite.ts`          | Modify | Declare the param in a Vega-Lite spec                                                      |
| `packages/vega-runtime/src/lib/spec-processing/types.ts`                    | Modify | `ParsedSpec.patchedDenebData`                                                              |
| `packages/vega-runtime/src/lib/spec-processing/parse.ts`                    | Modify | Record who owns the signal                                                                 |
| `packages/data-core/src/lib/dataset/types.ts`                               | Modify | `isTruncated` on the dataset types                                                         |
| `packages/app-core/src/state/dataset.ts`                                    | Modify | Hold the flag with the rows                                                                |
| `packages/app-core/src/features/visual-viewer/incremental-update.ts`        | Modify | Write the facts in the run that applies new values                                         |
| `packages/app-core/src/features/visual-viewer/components/vega-embed.tsx`    | Modify | Set the facts on a new view                                                                |
| `packages/app-core/src/features/visual-viewer/components/visual-viewer.tsx` | Modify | Pass the facts to the update in place                                                      |
| `packages/powerbi-host/src/lib/dataset/data-view.ts`                        | Modify | The truncation rule                                                                        |
| `packages/powerbi-host/src/state/dataset.ts`                                | Modify | Hold the flag with the rows                                                                |
| `packages/powerbi-host/src/lib/dataset/processing.ts`                       | Modify | Return type of the dataset mapper                                                          |
| `packages/powerbi-host/src/app/visual-kernel.ts`                            | Modify | Store the flag wherever rows are stored                                                    |
| `packages/powerbi-host/src/lib/state/sync.ts`                               | Modify | Hand the flag to the viewer                                                                |
| `packages/powerbi-host/src/__test__/harness/*`                              | Modify | Keep the test mirror of the kernel in step                                                 |
| `CLAUDE.md`                                                                 | Modify | Describe the feature                                                                       |

---

### Task 1: The `denebData` signal helpers

**Files:**

- Create: `packages/vega-runtime/src/lib/signals/deneb-data.ts`
- Modify: `packages/vega-runtime/src/lib/signals/index.ts`
- Test: `packages/vega-runtime/src/lib/signals/__tests__/deneb-data.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `packages/vega-runtime/src/lib/signals/__tests__/deneb-data.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
    DEFAULT_DENEB_DATASET_FACTS,
    SIGNAL_DENEB_DATA,
    definesDenebData,
    getDenebDataSignal,
    getDenebDataSignalValue,
    patchSpecWithDenebData
} from '../deneb-data';
import { DATASET_DEFAULT_NAME } from '../../spec-processing/patch-data';

describe('getDenebDataSignalValue', () => {
    it('keys the facts by the name of the dataset Deneb supplies', () => {
        const value = getDenebDataSignalValue({
            isTruncated: true,
            rowCount: 30000
        });
        expect(Object.keys(value)).toEqual([DATASET_DEFAULT_NAME]);
        expect(value.dataset).toEqual({ isTruncated: true, rowCount: 30000 });
    });

    it('copies the facts, so a later change to the input does not reach the signal', () => {
        const facts = { isTruncated: false, rowCount: 5 };
        const value = getDenebDataSignalValue(facts);
        facts.rowCount = 6;
        expect(value.dataset.rowCount).toBe(5);
    });
});

describe('getDenebDataSignal', () => {
    it('names the signal denebData', () => {
        expect(SIGNAL_DENEB_DATA).toBe('denebData');
        expect(getDenebDataSignal().name).toBe('denebData');
    });

    it('describes an empty, complete dataset when given no facts', () => {
        expect(DEFAULT_DENEB_DATASET_FACTS).toEqual({
            isTruncated: false,
            rowCount: 0
        });
        expect(getDenebDataSignal().value).toEqual({
            dataset: { isTruncated: false, rowCount: 0 }
        });
    });

    it('carries the facts it is given', () => {
        expect(
            getDenebDataSignal({ isTruncated: true, rowCount: 12 }).value
        ).toEqual({ dataset: { isTruncated: true, rowCount: 12 } });
    });
});

describe('definesDenebData', () => {
    it('is true for a spec with a top-level signal of that name', () => {
        expect(
            definesDenebData({ signals: [{ name: 'denebData', value: 1 }] })
        ).toBe(true);
    });

    it('is true for a spec with a top-level param of that name', () => {
        expect(
            definesDenebData({ params: [{ name: 'denebData', value: 1 }] })
        ).toBe(true);
    });

    it('is false when no signal or param has that name', () => {
        expect(
            definesDenebData({
                signals: [{ name: 'other' }],
                params: [{ name: 'another' }]
            })
        ).toBe(false);
    });

    it('is false for a spec with neither signals nor params', () => {
        expect(definesDenebData({})).toBe(false);
    });

    it('is false when signals or params is not a list, or holds an entry that is not an object', () => {
        expect(definesDenebData({ signals: 'denebData' })).toBe(false);
        expect(definesDenebData({ params: [null, 'denebData'] })).toBe(false);
    });
});

describe('patchSpecWithDenebData', () => {
    it('replaces the value of the signal in a Vega spec without changing the input', () => {
        const spec = {
            signals: [{ name: 'other', value: 1 }, getDenebDataSignal()]
        };
        const patched = patchSpecWithDenebData(spec, {
            isTruncated: true,
            rowCount: 30000
        });
        expect(patched.signals).toEqual([
            { name: 'other', value: 1 },
            {
                name: 'denebData',
                value: { dataset: { isTruncated: true, rowCount: 30000 } }
            }
        ]);
        expect(patched).not.toBe(spec);
        expect(spec.signals[1].value).toEqual({
            dataset: { isTruncated: false, rowCount: 0 }
        });
    });

    it('replaces the value of the param in a Vega-Lite spec', () => {
        const spec = { params: [getDenebDataSignal()], mark: 'bar' };
        const patched = patchSpecWithDenebData(spec, {
            isTruncated: false,
            rowCount: 7
        });
        expect(patched.params).toEqual([
            {
                name: 'denebData',
                value: { dataset: { isTruncated: false, rowCount: 7 } }
            }
        ]);
        expect(patched.mark).toBe('bar');
    });

    it('returns the input when the spec has no denebData entry', () => {
        const spec = { signals: [{ name: 'other', value: 1 }] };
        expect(
            patchSpecWithDenebData(spec, { isTruncated: true, rowCount: 1 })
        ).toBe(spec);
    });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm exec -w @deneb-viz/vega-runtime -- vitest run src/lib/signals/__tests__/deneb-data.test.ts`
Expected: FAIL. The import of `../deneb-data` cannot be resolved.

- [ ] **Step 3: Write the implementation**

Create `packages/vega-runtime/src/lib/signals/deneb-data.ts`:

```ts
/**
 * Facts about one dataset as the host delivered it, before any transform in
 * the spec.
 */
export interface DenebDatasetFacts {
    /** True when the host has more rows for this dataset than it delivered. */
    isTruncated: boolean;
    /** The number of rows the host delivered. */
    rowCount: number;
}

/**
 * The value of the `denebData` signal: one entry for each dataset Deneb
 * supplies, keyed by the dataset's name in the spec.
 *
 * Every expression that reads the signal is re-evaluated when any entry
 * changes, because Vega tracks whole signals. Keep to facts that change only
 * when data arrives.
 */
export interface DenebDataSignal {
    dataset: DenebDatasetFacts;
}

/**
 * Name of the signal (a param in Vega-Lite) that carries the dataset facts.
 */
export const SIGNAL_DENEB_DATA = 'denebData';

/**
 * The facts of an empty, complete dataset. A spec starts with these, and they
 * are replaced when a view is given its rows.
 */
export const DEFAULT_DENEB_DATASET_FACTS: Readonly<DenebDatasetFacts> = {
    isTruncated: false,
    rowCount: 0
};

/**
 * Build the value of the `denebData` signal from the facts of the main
 * dataset.
 */
export const getDenebDataSignalValue = (
    facts: DenebDatasetFacts
): DenebDataSignal => ({
    dataset: { isTruncated: facts.isTruncated, rowCount: facts.rowCount }
});

/**
 * Get the `denebData` entry for a spec. A Vega signal and a Vega-Lite param
 * share the `{ name, value }` shape.
 */
export const getDenebDataSignal = (
    facts: DenebDatasetFacts = DEFAULT_DENEB_DATASET_FACTS
): { name: string; value: DenebDataSignal } => ({
    name: SIGNAL_DENEB_DATA,
    value: getDenebDataSignalValue(facts)
});

/**
 * A spec is free-form JSON until it has been validated, so an entry is
 * checked before its name is read.
 */
const isDenebDataEntry = (entry: unknown): boolean =>
    typeof entry === 'object' &&
    entry !== null &&
    (entry as { name?: unknown }).name === SIGNAL_DENEB_DATA;

const hasDenebDataEntry = (entries: unknown): boolean =>
    Array.isArray(entries) && entries.some(isDenebDataEntry);

/**
 * Whether a spec has a top-level signal (Vega) or param (Vega-Lite) named
 * `denebData`. Params nested in a layer or unit are not looked at, the same
 * as for `denebContainer`.
 */
export const definesDenebData = (spec: object): boolean => {
    const { signals, params } = spec as {
        signals?: unknown;
        params?: unknown;
    };
    return hasDenebDataEntry(signals) || hasDenebDataEntry(params);
};

const replaceDenebDataValue = (
    entries: unknown,
    value: DenebDataSignal
): unknown =>
    Array.isArray(entries)
        ? entries.map((entry) =>
              isDenebDataEntry(entry) ? { ...(entry as object), value } : entry
          )
        : entries;

/**
 * Set the value of the `denebData` entry in a patched spec: `spec.signals`
 * (Vega) or `spec.params` (Vega-Lite). Returns the input when the spec has no
 * such entry.
 *
 * Call this only for a spec whose entry Deneb added. An entry the author
 * wrote is theirs and must not be replaced.
 */
export const patchSpecWithDenebData = <T extends object>(
    spec: T,
    facts: DenebDatasetFacts
): T => {
    if (!definesDenebData(spec)) {
        return spec;
    }
    const { signals, params } = spec as {
        signals?: unknown;
        params?: unknown;
    };
    const value = getDenebDataSignalValue(facts);
    return {
        ...spec,
        ...(signals === undefined
            ? {}
            : { signals: replaceDenebDataValue(signals, value) }),
        ...(params === undefined
            ? {}
            : { params: replaceDenebDataValue(params, value) })
    } as T;
};
```

In `packages/vega-runtime/src/lib/signals/index.ts`, add this export block after the `./deneb-container` block:

```ts
export {
    definesDenebData,
    getDenebDataSignal,
    getDenebDataSignalValue,
    patchSpecWithDenebData,
    DEFAULT_DENEB_DATASET_FACTS,
    SIGNAL_DENEB_DATA,
    type DenebDataSignal,
    type DenebDatasetFacts
} from './deneb-data';
```

Change the file's header comment from `Provides container dimension signals and legacy signal migration.` to `Provides the container and dataset signals, and legacy signal migration.`

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm exec -w @deneb-viz/vega-runtime -- vitest run src/lib/signals/__tests__/deneb-data.test.ts`
Expected: PASS, 13 tests.

- [ ] **Step 5: Commit**

```bash
npx prettier --write packages/vega-runtime/src/lib/signals
git add packages/vega-runtime/src/lib/signals
git commit -m "feat(vega-runtime): add the denebData signal helpers (#813)"
```

---

### Task 2: Declare the signal when a spec is parsed

**Files:**

- Modify: `packages/vega-runtime/src/lib/spec-processing/patch-vega.ts`
- Modify: `packages/vega-runtime/src/lib/spec-processing/patch-vega-lite.ts`
- Modify: `packages/vega-runtime/src/lib/spec-processing/types.ts`
- Modify: `packages/vega-runtime/src/lib/spec-processing/parse.ts`
- Test: `packages/vega-runtime/src/lib/spec-processing/__tests__/patch-vega.test.ts`
- Test: `packages/vega-runtime/src/lib/spec-processing/__tests__/patch-vega-lite.test.ts`
- Test: `packages/vega-runtime/src/lib/spec-processing/__tests__/parse.test.ts`

- [ ] **Step 1: Write the failing tests**

In `patch-vega.test.ts`, replace the first four import lines with:

```ts
import { describe, expect, it } from 'vitest';
import { parse, View, type Spec } from 'vega';
import { patchVegaSpec } from '../patch-vega';
import {
    patchSpecWithDenebData,
    SIGNAL_DENEB_CONTAINER,
    SIGNAL_DENEB_DATA
} from '../../signals';
```

Append to `patch-vega.test.ts`:

```ts
describe('patchVegaSpec: denebData', () => {
    const baseSpec: Spec = {
        $schema: 'https://vega.github.io/schema/vega/v5.json',
        marks: []
    };

    it('adds the denebData signal, describing an empty, complete dataset', () => {
        const patched = patchVegaSpec(baseSpec);
        const signal = patched.signals?.find(
            (entry) => entry.name === SIGNAL_DENEB_DATA
        );
        expect(signal).toEqual({
            name: 'denebData',
            value: { dataset: { isTruncated: false, rowCount: 0 } }
        });
    });

    it('keeps a denebData signal the spec defines and adds no second one', () => {
        const patched = patchVegaSpec({
            ...baseSpec,
            signals: [{ name: 'denebData', value: 'mine' }]
        });
        const signals = patched.signals?.filter(
            (entry) => entry.name === SIGNAL_DENEB_DATA
        );
        expect(signals).toEqual([{ name: 'denebData', value: 'mine' }]);
    });

    it('reports the delivered row count, not the count left after the spec filters the dataset', async () => {
        const spec: Spec = {
            ...baseSpec,
            data: [
                {
                    name: 'dataset',
                    values: Array.from({ length: 500 }, (_, index) => ({
                        index
                    })),
                    transform: [{ type: 'filter', expr: 'datum.index < 10' }]
                }
            ]
        };
        const patched = patchSpecWithDenebData(patchVegaSpec(spec), {
            isTruncated: false,
            rowCount: 500
        });
        const view = new View(parse(patched), { renderer: 'none' });
        await view.runAsync();
        expect(view.data('dataset')).toHaveLength(10);
        expect(view.signal(SIGNAL_DENEB_DATA)).toEqual({
            dataset: { isTruncated: false, rowCount: 500 }
        });
        view.finalize();
    });
});
```

In `patch-vega-lite.test.ts`, change the signals import to:

```ts
import { SIGNAL_DENEB_CONTAINER, SIGNAL_DENEB_DATA } from '../../signals';
```

Append to `patch-vega-lite.test.ts`:

```ts
describe('patchVegaLiteSpec: denebData', () => {
    const baseSpec: TopLevelSpec = {
        $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
        data: { name: 'dataset' },
        mark: 'bar'
    };

    it('adds the denebData param, describing an empty, complete dataset', () => {
        const patched = patchVegaLiteSpec(baseSpec);
        const param = patched.params?.find(
            (entry) => entry.name === SIGNAL_DENEB_DATA
        );
        expect(param).toEqual({
            name: 'denebData',
            value: { dataset: { isTruncated: false, rowCount: 0 } }
        });
    });

    it('keeps a denebData param the spec defines and adds no second one', () => {
        const patched = patchVegaLiteSpec({
            ...baseSpec,
            params: [{ name: 'denebData', value: 'mine' }]
        });
        const params = patched.params?.filter(
            (entry) => entry.name === SIGNAL_DENEB_DATA
        );
        expect(params).toEqual([{ name: 'denebData', value: 'mine' }]);
    });

    it('compiles to a top-level Vega signal', () => {
        const compiled = compile(patchVegaLiteSpec(baseSpec)).spec;
        expect(
            compiled.signals?.some((entry) => entry.name === SIGNAL_DENEB_DATA)
        ).toBe(true);
    });
});
```

Append to `parse.test.ts`:

```ts
describe('parseSpec: denebData', () => {
    const namedDenebData = (spec: unknown) =>
        (
            spec as { signals?: Array<{ name: string; value?: unknown }> }
        ).signals?.filter((entry) => entry.name === 'denebData');

    it('lets a Vega spec read denebData in an expression', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "signals": [
                { "name": "rows", "update": "denebData.dataset.rowCount" }
            ],
            "marks": []
        }`;
        const result = parseSpec({ spec, provider: 'vega' });
        expect(result.status).toBe('valid');
        expect(result.patchedDenebData).toBe(true);
    });

    it('lets a Vega-Lite spec read denebData in an expression', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
            "data": { "name": "dataset" },
            "mark": "bar",
            "encoding": {
                "opacity": {
                    "condition": {
                        "test": "denebData.dataset.isTruncated",
                        "value": 0.5
                    },
                    "value": 1
                }
            }
        }`;
        const result = parseSpec({ spec, provider: 'vegaLite' });
        expect(result.status).toBe('valid');
        expect(result.patchedDenebData).toBe(true);
    });

    it('records that a spec with its own denebData signal keeps it', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "signals": [{ "name": "denebData", "value": 1 }],
            "marks": []
        }`;
        const result = parseSpec({ spec, provider: 'vega' });
        expect(result.status).toBe('valid');
        expect(result.patchedDenebData).toBe(false);
        expect(namedDenebData(result.spec)).toEqual([
            { name: 'denebData', value: 1 }
        ]);
    });

    it('reports no denebData patch when the spec does not parse', () => {
        const result = parseSpec({ spec: '{', provider: 'vega' });
        expect(result.status).toBe('error');
        expect(result.patchedDenebData).toBe(false);
    });
});
```

Four existing assertions count the entries Deneb adds. Update them:

- `patch-vega.test.ts`: `expect(patched.signals).toHaveLength(3); // 2 custom + 1 denebContainer` becomes `expect(patched.signals).toHaveLength(4); // 2 custom + denebContainer + denebData`
- `patch-vega.test.ts`: `expect(patched.signals).toHaveLength(3); // denebContainer + 2 additional` becomes `expect(patched.signals).toHaveLength(4); // denebContainer + denebData + 2 additional`
- `patch-vega-lite.test.ts`: `expect(patched.params).toHaveLength(3); // 2 custom + 1 denebContainer` becomes `expect(patched.params).toHaveLength(4); // 2 custom + denebContainer + denebData`
- `patch-vega-lite.test.ts`: `expect(patched.params).toHaveLength(3); // denebContainer + 2 additional` becomes `expect(patched.params).toHaveLength(4); // denebContainer + denebData + 2 additional`

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm exec -w @deneb-viz/vega-runtime -- vitest run src/lib/spec-processing/__tests__/patch-vega.test.ts src/lib/spec-processing/__tests__/patch-vega-lite.test.ts src/lib/spec-processing/__tests__/parse.test.ts`
Expected: FAIL. No `denebData` entry is added, the four counts are 3, the Vega spec that reads `denebData` has status `error` (Vega reports an unrecognised signal name), and `patchedDenebData` is `undefined`.

- [ ] **Step 3: Declare the signal in both patchers**

In `patch-vega.ts`, replace the import from `'../signals'` with:

```ts
import {
    definesDenebData,
    getDenebContainerSignalFromDimensions,
    getDenebDataSignal,
    SIGNAL_DENEB_CONTAINER
} from '../signals';
```

and replace the `signals` property of `patches` with:

```text
signals: [
    ...(spec.signals || []),
    ...(hasSignalNamed(spec, SIGNAL_DENEB_CONTAINER)
        ? []
        : [getDenebContainerSignalFromDimensions(containerDimensions)]),
    // The facts start as those of an empty, complete dataset. The
    // real ones are set when a view is given its rows. A spec that
    // defines the signal keeps its own.
    ...(definesDenebData(spec) ? [] : [getDenebDataSignal()]),
    ...additionalSignals
]
```

In the doc comment of `patchVegaSpec`, change the list of patches to:

```ts
 * Patches applied:
 * 1. Adds denebContainer signal with container dimensions
 * 2. Adds denebData signal with the facts of an empty, complete dataset
 * 3. Sets responsive width/height if not specified (and no user-defined signal exists)
 * 4. Merges additional signals if provided
```

In `patch-vega-lite.ts`, replace the import from `'../signals'` with:

```ts
import {
    definesDenebData,
    getDenebContainerSignalFromDimensions,
    getDenebDataSignal,
    SIGNAL_DENEB_CONTAINER
} from '../signals';
```

and replace the `params` property of `patches` with:

```text
params: [
    ...(sized.params || []),
    ...(hasParamNamed(sized, SIGNAL_DENEB_CONTAINER)
        ? []
        : [getDenebContainerSignalFromDimensions(containerDimensions) as any]),
    // The facts start as those of an empty, complete dataset. The
    // real ones are set when a view is given its rows. A spec that
    // defines the param keeps its own.
    ...(definesDenebData(sized) ? [] : [getDenebDataSignal() as any]),
    ...additionalParams
]
```

In the doc comment of `patchVegaLiteSpec`, change the list of patches to:

```ts
 * Patches applied:
 * 1. Adds denebContainer param with container dimensions
 * 2. Adds denebData param with the facts of an empty, complete dataset
 * 3. For standard layouts: sets responsive width/height to 'container'
 *    (autosize is left for Vega-Lite to infer — see patchVegaLiteResponsiveSizing)
 * 4. For non-standard layouts: only adds the params (no container sizing)
 * 5. Merges additional params if provided
```

- [ ] **Step 4: Record who owns the signal**

In `types.ts`, add this property to `ParsedSpec`, after `bindingsSettings`:

```ts
/**
 * Whether Deneb added the `denebData` signal. False when the spec defines
 * a top-level signal or param of that name: that one is the author's, and
 * Deneb never writes to it. False when parsing fails.
 */
patchedDenebData: boolean;
```

In `parse.ts`, replace the import from `'../signals'` with:

```ts
import {
    definesDenebData,
    replaceLegacySignalReferences,
    logLegacySignalWarning,
    NO_PATCHED_DIMENSIONS
} from '../signals';
```

Add this directly after the `patchedDimensions` constant:

```ts
// The `denebData` signal is Deneb's when the spec did not define one. The
// patched spec has an entry of that name either way, so this is the only
// point where ownership can still be observed.
const patchedDenebData = !definesDenebData(extracted.spec as object);
```

`parseSpec` has three `status: 'error'` returns. Add `patchedDenebData: false` as the last property of each. The first becomes:

```ts
return {
    status: 'error',
    spec: null,
    config: null,
    errors: ['Specification JSON parse error:', ...parsedSpec.errors],
    warnings,
    patchedDimensions: NO_PATCHED_DIMENSIONS,
    boundSignals: [],
    bindingsSettings: DEFAULT_BINDINGS_SETTINGS,
    patchedDenebData: false
};
```

Replace the final `status: 'valid'` return with:

```ts
return {
    status: 'valid',
    spec: patchedSpec,
    config,
    errors: [],
    warnings,
    patchedDimensions,
    boundSignals,
    bindingsSettings: extracted.settings,
    patchedDenebData
};
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npm exec -w @deneb-viz/vega-runtime -- vitest run src/lib/spec-processing src/lib/signals`
Expected: PASS for every file in both folders.

- [ ] **Step 6: Check coverage and build**

Run: `npm run test -w @deneb-viz/vega-runtime`
Expected: PASS, with no coverage threshold error.

Run: `npm run build -w @deneb-viz/vega-runtime`
Expected: exits with no TypeScript error. app-core reads this build in Task 4.

- [ ] **Step 7: Commit**

```bash
npx prettier --write packages/vega-runtime/src/lib/spec-processing
git add packages/vega-runtime/src/lib/spec-processing
git commit -m "feat(vega-runtime): declare the denebData signal when a spec is parsed (#813)"
```

---

### Task 3: Hold the truncation flag with the rows in the viewer

**Files:**

- Modify: `packages/data-core/src/lib/dataset/types.ts`
- Modify: `packages/app-core/src/state/dataset.ts`
- Test: `packages/app-core/src/state/__tests__/dataset.test.ts` (create)

- [ ] **Step 1: Write the failing tests**

Create `packages/app-core/src/state/__tests__/dataset.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';

vi.mock('@deneb-viz/utils/logging', () => ({
    logDebug: vi.fn()
}));
vi.mock('@deneb-viz/json-processing', () => ({
    areAllCreateDataRequirementsMet: vi.fn(() => ({}))
}));

import { createDatasetSlice } from '../dataset';
import type { CoreStoreState } from '../state';

/**
 * Runs the dataset slice against a plain object in place of the store. The
 * slice only reads `create.metadata` from the rest of the state.
 */
const makeSliceHarness = () => {
    let state = {
        create: { metadata: undefined }
    } as unknown as CoreStoreState;
    const set = (
        updater: (current: CoreStoreState) => Partial<CoreStoreState>
    ) => {
        state = { ...state, ...updater(state) };
    };
    const slice = createDatasetSlice()(
        set as never,
        (() => state) as never,
        {} as never
    );
    state = { ...state, ...slice };
    return { getState: () => state };
};

describe('dataset slice', () => {
    it('starts with an empty dataset that is not truncated', () => {
        const { getState } = makeSliceHarness();
        expect(getState().dataset).toEqual({
            fields: {},
            values: [],
            isTruncated: false
        });
    });

    it('stores the truncation flag in the same write as the rows', () => {
        const { getState } = makeSliceHarness();
        getState().updateDataset({
            dataset: {
                fields: ['a'],
                values: [{ a: 1 }, { a: 2 }],
                isTruncated: true
            }
        });
        expect(getState().dataset.values).toEqual([{ a: 1 }, { a: 2 }]);
        expect(getState().dataset.isTruncated).toBe(true);
    });

    it('treats a dataset from a host that says nothing as complete', () => {
        const { getState } = makeSliceHarness();
        getState().updateDataset({
            dataset: { fields: ['a'], values: [{ a: 1 }] }
        });
        expect(getState().dataset.isTruncated).toBe(false);
    });

    it('clears the flag when a complete dataset follows a truncated one', () => {
        const { getState } = makeSliceHarness();
        getState().updateDataset({
            dataset: { fields: ['a'], values: [{ a: 1 }], isTruncated: true }
        });
        getState().updateDataset({
            dataset: { fields: ['a'], values: [{ a: 1 }], isTruncated: false }
        });
        expect(getState().dataset.isTruncated).toBe(false);
    });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm exec -w @deneb-viz/app-core -- vitest run src/state/__tests__/dataset.test.ts`
Expected: FAIL. The dataset has no `isTruncated` property, so all four tests fail.

- [ ] **Step 3: Add the flag to the dataset types**

In `packages/data-core/src/lib/dataset/types.ts`, replace the two type definitions with:

```ts
/**
 * Internal dataset type - always has normalized DatasetFields.
 */
export type TabularDataset = {
    fields: DatasetFields;
    values: VegaDatum[];
    /**
     * True when the host has more rows than `values` holds.
     */
    isTruncated: boolean;
};

/**
 * Input dataset type - accepts flexible field formats.
 * Arrays are normalized to records internally.
 *
 * @example
 * // Simple format
 * { fields: ['a', 'b'], values: [...] }
 *
 * @example
 * // Full format
 * { fields: { a: { role: 'grouping' } }, values: [...] }
 */
export type TabularDatasetInput = {
    fields: DatasetFieldsInput;
    values: VegaDatum[];
    /**
     * True when the host has more rows than `values` holds. A host that
     * always supplies every row can leave it out.
     */
    isTruncated?: boolean;
};
```

Run: `npm run build -w @deneb-viz/data-core`
Expected: exits with no TypeScript error.

- [ ] **Step 4: Hold the flag in the slice**

In `packages/app-core/src/state/dataset.ts`, replace the slice's initial `dataset` with:

```ts
        dataset: {
            fields: {},
            values: [],
            isTruncated: false
        },
```

and in `handleUpdateDataset`, replace the `dataset` constant with:

```ts
const dataset: TabularDataset = {
    fields: normalizedFields,
    values: payload.dataset.values,
    isTruncated: payload.dataset.isTruncated ?? false
};
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npm exec -w @deneb-viz/app-core -- vitest run src/state/__tests__/dataset.test.ts`
Expected: PASS, 4 tests.

Run: `npm run typecheck -w @deneb-viz/app-core`
Expected: one error, which is already on `main` and is not caused by this work: `deneb-platform-provider.tsx(9,36): error TS2503: Cannot find namespace 'JSX'`. No other error.

- [ ] **Step 6: Commit**

```bash
npx prettier --write packages/data-core/src/lib/dataset/types.ts packages/app-core/src/state/dataset.ts packages/app-core/src/state/__tests__/dataset.test.ts
git add packages/data-core/src/lib/dataset/types.ts packages/app-core/src/state/dataset.ts packages/app-core/src/state/__tests__/dataset.test.ts
git commit -m "feat(app-core): hold the dataset's truncation flag with its rows (#813)"
```

---

### Task 4: Set the facts in the step that gives a view its rows

**Files:**

- Modify: `packages/app-core/src/features/visual-viewer/incremental-update.ts`
- Modify: `packages/app-core/src/features/visual-viewer/components/vega-embed.tsx`
- Modify: `packages/app-core/src/features/visual-viewer/components/visual-viewer.tsx`
- Test: `packages/app-core/src/features/visual-viewer/__tests__/incremental-update.test.ts`
- Test: `packages/app-core/src/features/visual-viewer/__tests__/dataset-facts-wiring.test.ts` (create)

- [ ] **Step 1: Write the failing tests**

In `incremental-update.test.ts`, replace the `view` object inside `makeFakeView` with the one below. It adds `signal`, and its `runAsync` calls the `prerun` callback it is given, as Vega does:

```ts
const view = {
    error: originalError,
    data: vi.fn(),
    signal: vi.fn(),
    runAsync: vi.fn((_encode?: string, prerun?: () => void) => {
        prerun?.();
        let resolve!: (value?: unknown) => void;
        let reject!: (reason?: unknown) => void;
        const promise = new Promise<unknown>((res, rej) => {
            resolve = res;
            reject = rej;
        });
        deferreds.push({ promise, resolve, reject });
        return promise;
    })
};
```

Add this block after the `performIncrementalUpdate — happy path` block:

```ts
describe('performIncrementalUpdate — dataset facts', () => {
    it('writes the facts to denebData in the run that applies the values', async () => {
        const { view, deferreds } = makeFakeView();
        const callOrder: string[] = [];
        view.data.mockImplementation(() => callOrder.push('data'));
        view.signal.mockImplementation(() => callOrder.push('signal'));

        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            datasetFacts: { isTruncated: true, rowCount: 1 },
            onFailure: vi.fn(),
            onSuccess: vi.fn()
        });

        expect(view.signal).toHaveBeenCalledWith('denebData', {
            dataset: { isTruncated: true, rowCount: 1 }
        });
        expect(view.runAsync).toHaveBeenCalledTimes(1);
        expect(callOrder).toEqual(['data', 'signal']);

        deferreds[0].resolve(view);
        await flush();
    });

    it('writes no signal when it is given no facts', async () => {
        const { view, deferreds } = makeFakeView();

        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            onFailure: vi.fn(),
            onSuccess: vi.fn()
        });

        expect(view.signal).not.toHaveBeenCalled();
        expect(view.data).toHaveBeenCalledTimes(1);

        deferreds[0].resolve(view);
        await flush();
    });

    it('reports a failure, so the caller re-compiles, when the signal cannot be written', async () => {
        const { view } = makeFakeView();
        view.signal.mockImplementation(() => {
            throw new Error('Unrecognized signal name: "denebData"');
        });
        const onFailure = vi.fn();
        const onSuccess = vi.fn();

        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            datasetFacts: { isTruncated: false, rowCount: 1 },
            onFailure,
            onSuccess
        });
        await flush();

        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(onSuccess).not.toHaveBeenCalled();
    });
});
```

Create `packages/app-core/src/features/visual-viewer/__tests__/dataset-facts-wiring.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Structural canary for how the `denebData` facts reach a view. The
 * workspace has no component render tests, so the logic is tested in
 * incremental-update.test.ts and in vega-runtime, and this locks the wiring
 * of the two components.
 */
describe('dataset facts wiring', () => {
    const readSource = (fileName: string) =>
        readFileSync(resolve(__dirname, '..', 'components', fileName), 'utf8');
    const embedSource = readSource('vega-embed.tsx');
    const viewerSource = readSource('visual-viewer.tsx');

    it('sets the facts on a new view where the rows are patched in', () => {
        expect(embedSource).toMatch(/patchSpecWithData\(/);
        expect(embedSource).toMatch(/patchSpecWithDenebData\(/);
    });

    it('leaves a spec that defines denebData itself alone when embedding', () => {
        expect(embedSource).toMatch(/compilation\.parsed\.patchedDenebData/);
    });

    it('reads the truncation flag from the dataset the rows come from', () => {
        expect(embedSource).toMatch(/isTruncated: state\.dataset\.isTruncated/);
        expect(viewerSource).toMatch(
            /isTruncated: state\.dataset\.isTruncated/
        );
    });

    it('gives the facts to an update in place only when Deneb owns the signal', () => {
        expect(viewerSource).toMatch(/datasetFacts: patchedDenebData/);
    });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm exec -w @deneb-viz/app-core -- vitest run src/features/visual-viewer/__tests__/incremental-update.test.ts src/features/visual-viewer/__tests__/dataset-facts-wiring.test.ts`
Expected: FAIL. `view.signal` is never called, the test of a signal that cannot be written gets no `onFailure`, and none of the wiring patterns are in the two components.

- [ ] **Step 3: Write the facts in the run that applies new values**

In `incremental-update.ts`, replace the three import lines with:

```ts
import { type View } from 'vega';
import { logDebug } from '@deneb-viz/utils/logging';
import { DATASET_DEFAULT_NAME } from '@deneb-viz/data-core/dataset';
import {
    getDenebDataSignalValue,
    SIGNAL_DENEB_DATA,
    type DenebDatasetFacts
} from '@deneb-viz/vega-runtime/signals';
```

Add this type after `ViewWithError`:

```ts
/**
 * `View.runAsync` with the `prerun` callback that Vega documents and
 * implements. Vega's type declarations give the method no parameters.
 */
type RunAsyncWithPrerun = (
    this: View,
    encode: string | undefined,
    prerun: () => void
) => Promise<View>;
```

Add this property to `IncrementalUpdateOptions`, after `values`:

```ts
    /**
     * Facts about the new values, written to the `denebData` signal in the
     * run that applies them. Leave it out when the spec defines `denebData`
     * itself: that signal is the author's and is never written.
     */
    datasetFacts?: DenebDatasetFacts;
```

Change the function's parameter list to:

```ts
export const performIncrementalUpdate = ({
    view,
    values,
    datasetFacts,
    onFailure,
    onSuccess
}: IncrementalUpdateOptions): void => {
```

Inside the `try` block, replace:

```ts
        view.data(DATASET_DEFAULT_NAME, valuesCopy);
        view.runAsync()
            .then(() => {
```

with:

```ts
        view.data(DATASET_DEFAULT_NAME, valuesCopy);
        /**
         * The facts are set as the run that applies the values starts, so no
         * frame is drawn with new rows and old facts. A signal set while a
         * run is paused on an asynchronous operator can be missed by that
         * run, which is why Vega's own bindings write at this point too.
         */
        (view.runAsync as RunAsyncWithPrerun)
            .call(view, undefined, () => {
                if (datasetFacts) {
                    view.signal(
                        SIGNAL_DENEB_DATA,
                        getDenebDataSignalValue(datasetFacts)
                    );
                }
            })
            .then(() => {
```

In the function's doc comment, add this line to the list under `This function handles:`:

```ts
 * - Writing the dataset facts to `denebData` in the same run as the data
```

- [ ] **Step 4: Set the facts on a new view**

In `vega-embed.tsx`, add this import after the `patchSpecWithData` import:

```ts
import { patchSpecWithDenebData } from '@deneb-viz/vega-runtime/signals';
```

Replace the store selector with:

```ts
const {
    compilation,
    generateRenderId,
    isTruncated,
    logError,
    provider,
    setViewReady,
    values
} = useDenebState((state) => ({
    compilation: state.compilation.result,
    generateRenderId: state.interface.generateRenderId,
    isTruncated: state.dataset.isTruncated,
    logError: state.compilation.logError,
    provider: state.project.provider,
    setViewReady: state.compilation.setViewReady,
    values: state.dataset.values
}));
```

Inside the `spec` memo, replace:

```ts
const patchedSpec = patchSpecWithData(
    compilation.parsed.spec as object,
    values,
    provider
);
```

with:

```ts
const specWithData = patchSpecWithData(
    compilation.parsed.spec as object,
    values,
    provider
);

// The facts are set where the rows are patched in, so a new view
// never starts with rows from one delivery and facts from another.
// Like `values`, `isTruncated` is read here and is not a dependency
// of this memo. A spec that defines `denebData` itself keeps its own.
const patchedSpec = compilation.parsed.patchedDenebData
    ? patchSpecWithDenebData(specWithData, {
          isTruncated,
          rowCount: values.length
      })
    : specWithData;
```

- [ ] **Step 5: Pass the facts to the update in place**

In `visual-viewer.tsx`, in the destructuring of the `useDenebState` result, add `isTruncated,` on the line after `values,` and `patchedDenebData` after `bindingsSettings`:

```ts
        lastCompiled,
        values,
        isTruncated,
        compileSpec,
```

```ts
        boundSignals,
        bindingsSettings,
        patchedDenebData
    } = useDenebState((state) => ({
```

In the selector object, add `isTruncated` after `values`, and `patchedDenebData` as the last property:

```ts
        values: state.dataset.values,
        isTruncated: state.dataset.isTruncated,
```

```ts
        bindingsSettings:
            state.compilation.result?.parsed.bindingsSettings ??
            DEFAULT_BINDINGS_SETTINGS,
        patchedDenebData:
            state.compilation.result?.parsed.patchedDenebData ?? false
    }));
```

In the call to `performIncrementalUpdate`, add `datasetFacts` after `values`:

```ts
        performIncrementalUpdate({
            view,
            values,
            // A spec that defines `denebData` itself keeps its own value.
            datasetFacts: patchedDenebData
                ? { isTruncated, rowCount: values.length }
                : undefined,
            onFailure: (reason, errorDetails) => {
```

In that effect's dependency array, add the two new values after `values`:

```ts
    }, [
        values,
        isTruncated,
        patchedDenebData,
        viewReady,
```

- [ ] **Step 6: Run the tests to verify they pass**

Run: `npm exec -w @deneb-viz/app-core -- vitest run src/features/visual-viewer`
Expected: PASS for every file in the folder.

Run: `npm run typecheck -w @deneb-viz/app-core`
Expected: one error, which is already on `main` and is not caused by this work: `deneb-platform-provider.tsx(9,36): error TS2503: Cannot find namespace 'JSX'`. No other error.

- [ ] **Step 7: Build and commit**

Run: `npm run build -w @deneb-viz/app-core`
Expected: exits with no error. powerbi-host reads this build in Task 5.

```bash
npx prettier --write packages/app-core/src/features/visual-viewer
git add packages/app-core/src/features/visual-viewer
git commit -m "feat(app-core): set the denebData facts with a view's rows (#813)"
```

---

### Task 5: The Power BI host reports truncation

**Files:**

- Modify: `packages/powerbi-host/src/lib/dataset/data-view.ts`
- Modify: `packages/powerbi-host/src/lib/dataset/index.ts`
- Modify: `packages/powerbi-host/src/state/dataset.ts`
- Modify: `packages/powerbi-host/src/lib/dataset/processing.ts`
- Modify: `packages/powerbi-host/src/app/visual-kernel.ts`
- Modify: `packages/powerbi-host/src/lib/state/sync.ts`
- Modify: `packages/powerbi-host/src/__test__/harness/mock-dataset-slice.ts`
- Modify: `packages/powerbi-host/src/__test__/harness/update-cycle-driver.ts`
- Test: `packages/powerbi-host/src/lib/dataset/__test__/data-view.test.ts`
- Test: `packages/powerbi-host/src/__test__/harness/scenarios.test.ts`
- Test: `packages/powerbi-host/src/lib/dataset/__test__/dataset-facts-wiring.test.ts` (create)

The harness under `src/__test__/harness/` does not run the real `VisualKernel`. `update-cycle-driver.ts` mirrors the kernel's dataset dispatch against a mock slice, and its header says the mirror must change when the kernel does. This task changes both.

- [ ] **Step 1: Write the failing test for the rule**

In `data-view.test.ts`, change the import of `../data-view` to:

```ts
import { isDataViewTruncated, resolveDatasetUpdateAction } from '../data-view';
```

Append:

```ts
describe('isDataViewTruncated', () => {
    it('is true when Power BI marks the data view as one window of a larger result', () => {
        // Power BI sets `segment` to an empty object.
        expect(isDataViewTruncated({ columns: [], segment: {} })).toBe(true);
    });

    it('is false when the data view holds the whole result', () => {
        expect(isDataViewTruncated({ columns: [] })).toBe(false);
    });

    it('is false when there is no data view metadata', () => {
        expect(isDataViewTruncated(undefined)).toBe(false);
    });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm exec -w @deneb-viz/powerbi-host -- vitest run src/lib/dataset/__test__/data-view.test.ts`
Expected: FAIL. `isDataViewTruncated` is not a function.

- [ ] **Step 3: Write the rule**

In `data-view.ts`, add after `canFetchMoreFromDataview`:

```ts
/**
 * Whether the host has more rows than this data view holds. Power BI sets
 * `metadata.segment` on a data view that is one window of a larger result,
 * whether or not the visual goes on to ask for the rest. A window that holds
 * every row has no `segment`, however many rows that is.
 */
export const isDataViewTruncated = (
    metadata: powerbi.DataViewMetadata | undefined
): boolean => Boolean(metadata?.segment);
```

In `packages/powerbi-host/src/lib/dataset/index.ts`, replace the first export block with:

```ts
export {
    canFetchMoreFromDataview,
    getCategoricalDataViewFromOptions,
    getCategoricalRowCount,
    isDataViewTruncated,
    resolveDatasetUpdateAction
} from './data-view';
```

Run: `npm exec -w @deneb-viz/powerbi-host -- vitest run src/lib/dataset/__test__/data-view.test.ts`
Expected: PASS.

- [ ] **Step 4: Write the failing scenario tests**

In `scenarios.test.ts`, add this block after the `scenario: viewer↔editor transition interrupts a segmented fetch` block:

```ts
// ─── Scenario: the truncation flag is stored with the rows ───────────────────

describe('scenario: the dataset records whether the host has more rows', () => {
    it('a full window with more rows behind it, fetching more off → truncated', async () => {
        const driver = await createDriver({ dataLimitOverride: false });
        driver.update(
            buildUpdateOptions({
                dataView: buildDataView({
                    categorical: buildCategorical(30000),
                    segment: true
                }),
                operationKind: OPERATION_KIND_CREATE
            })
        );
        expect(driver.actions.at(-1)).toEqual({
            kind: 'finalise',
            reason: 'normal'
        });
        expect(driver.host.fetchMoreCalls).toHaveLength(0);
        expect(driver.dataset.state.rowsLoaded).toBe(30000);
        expect(driver.dataset.state.isTruncated).toBe(true);
    });

    it('a window that holds every row → not truncated, however many rows it has', async () => {
        const driver = await createDriver({ dataLimitOverride: false });
        driver.update(
            buildUpdateOptions({
                dataView: buildDataView({
                    categorical: buildCategorical(30000)
                }),
                operationKind: OPERATION_KIND_CREATE
            })
        );
        expect(driver.dataset.state.rowsLoaded).toBe(30000);
        expect(driver.dataset.state.isTruncated).toBe(false);
    });

    it('fetching more on, every row arrives → not truncated', async () => {
        const driver = await createDriver({ fetchMoreResponses: [true] });
        driver.update(
            buildUpdateOptions({
                dataView: buildDataView({
                    categorical: buildCategorical(30000),
                    segment: true
                }),
                operationKind: OPERATION_KIND_CREATE
            })
        );
        driver.update(
            buildUpdateOptions({
                dataView: buildDataView({
                    categorical: buildCategorical(30001)
                }),
                operationKind: OPERATION_KIND_APPEND
            })
        );
        expect(driver.dataset.state.rowsLoaded).toBe(30001);
        expect(driver.dataset.state.isTruncated).toBe(false);
    });

    it('fetching more on, the host declines to supply more → truncated', async () => {
        const driver = await createDriver({ fetchMoreResponses: [false] });
        driver.update(
            buildUpdateOptions({
                dataView: buildDataView({
                    categorical: buildCategorical(30000),
                    segment: true
                }),
                operationKind: OPERATION_KIND_CREATE
            })
        );
        expect(driver.dataset.setDatasetCalls).toHaveLength(1);
        expect(driver.dataset.state.rowsLoaded).toBe(30000);
        expect(driver.dataset.state.isTruncated).toBe(true);
    });

    it('a complete delivery after a truncated one clears the flag', async () => {
        const driver = await createDriver({ dataLimitOverride: false });
        driver.update(
            buildUpdateOptions({
                dataView: buildDataView({
                    categorical: buildCategorical(30000),
                    segment: true
                }),
                operationKind: OPERATION_KIND_CREATE
            })
        );
        expect(driver.dataset.state.isTruncated).toBe(true);
        driver.update(
            buildUpdateOptions({
                dataView: buildDataView({
                    categorical: buildCategorical(500)
                }),
                operationKind: OPERATION_KIND_CREATE
            })
        );
        expect(driver.dataset.state.rowsLoaded).toBe(500);
        expect(driver.dataset.state.isTruncated).toBe(false);
    });

    it('a partial re-delivery that is set aside leaves the flag as it was', async () => {
        const fullyLoadedValues = Array.from({ length: 45000 }, (_, i) => ({
            __row: i
        }));
        const driver = await createDriver({
            fetchMoreResponses: [true],
            initialDatasetState: {
                isFetchingAdditional: true,
                rowsLoaded: 45000,
                values: fullyLoadedValues,
                isTruncated: false
            }
        });

        // The host sends the first window again, marked as partial.
        driver.update(buildReducedRestartCreate(30000));

        expect(driver.actions).toEqual([
            { kind: 'finalise', reason: 'recover-interrupted-fetch' }
        ]);
        expect(driver.dataset.setDatasetCalls).toHaveLength(0);
        expect(driver.dataset.state.values).toBe(fullyLoadedValues);
        expect(driver.dataset.state.isTruncated).toBe(false);
    });
});
```

Run: `npm exec -w @deneb-viz/powerbi-host -- vitest run src/__test__/harness/scenarios.test.ts`
Expected: FAIL. `driver.dataset.state.isTruncated` is `undefined` in all six new tests, because the mock slice does not hold the flag yet.

- [ ] **Step 5: Update the harness mirror**

In `mock-dataset-slice.ts`, change the last line of the header comment from ` *  - \`setDataset\` replaces \`values\` and \`rowsLoaded\` together.` to:

```ts
 *  - `setDataset` replaces `values`, `rowsLoaded` and `isTruncated`
 *    together. Nothing else writes `isTruncated`.
```

Replace the `MockDatasetState` and `SetDatasetPayload` types with:

```ts
export type MockDatasetState = {
    isFetchingAdditional: boolean;
    isTruncated: boolean;
    rowsLoaded: number;
    values: unknown[];
};
```

```ts
/** What the stand-in for `getMappedDataset` returns. */
export type MappedDatasetPayload = {
    values: unknown[];
    rowsLoaded: number;
};

export type SetDatasetPayload = MappedDatasetPayload & {
    isTruncated: boolean;
};
```

In `createMockDatasetSlice`, replace the `state` constant and the `setDataset` function with:

```ts
const state: MockDatasetState = {
    isFetchingAdditional: initial.isFetchingAdditional ?? false,
    isTruncated: initial.isTruncated ?? false,
    rowsLoaded: initial.rowsLoaded ?? 0,
    values: initial.values ?? []
};
```

```ts
        setDataset: (payload) => {
            setDatasetCalls.push(payload);
            state.values = payload.values;
            state.rowsLoaded = payload.rowsLoaded;
            state.isTruncated = payload.isTruncated;
        },
```

In `update-cycle-driver.ts`:

Add `isDataViewTruncated,` to the import from `'../../lib/dataset/data-view'`, after `getCategoricalRowCount,`.

Replace the import from `'./mock-dataset-slice'` with:

```ts
import {
    createMockDatasetSlice,
    type MappedDatasetPayload,
    type MockDatasetSlice,
    type MockDatasetState
} from './mock-dataset-slice';
```

Change the type of `mapDataset` in `UpdateCycleDriverConfig` and the return type of `defaultMapDataset` from `SetDatasetPayload` to `MappedDatasetPayload`.

Replace `dispatchFetchMore`'s signature and its `setDataset` call:

```ts
    const dispatchFetchMore = (
        categorical: powerbi.DataViewCategorical,
        rowsLoaded: number,
        isTruncated: boolean
    ): void => {
```

```ts
        dataset.setDataset({ ...mapDataset(categorical), isTruncated });
        coordinator.bindPendingRenderCurrent();
    };
```

Replace `dispatchNormalFinalise` with:

```ts
const dispatchNormalFinalise = (
    categorical: powerbi.DataViewCategorical,
    rowsLoaded: number,
    isTruncated: boolean
): void => {
    dataset.setIsFetchingAdditional({
        isFetchingAdditional: false,
        rowsLoaded
    });
    dataset.setDataset({ ...mapDataset(categorical), isTruncated });
    coordinator.bindPendingRenderCurrent();
};
```

In `resolveDataset`, add after the `canFetchMore` constant:

```ts
const isTruncated = isDataViewTruncated(
    options?.dataViews?.[0]?.metadata as powerbi.DataViewMetadata
);
```

and pass it at both call sites: `dispatchFetchMore(categorical, rowsLoaded, isTruncated);` and `dispatchNormalFinalise(categorical, rowsLoaded, isTruncated);`.

Run: `npm exec -w @deneb-viz/powerbi-host -- vitest run src/__test__/harness`
Expected: PASS for every file in the folder.

- [ ] **Step 6: Write the failing wiring test**

Create `packages/powerbi-host/src/lib/dataset/__test__/dataset-facts-wiring.test.ts`:

```ts
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Structural canary for the truncation flag. The kernel cannot be built in a
 * node test, so its dispatch is mirrored by the update-cycle driver. This
 * locks the real kernel and the store sync to the shape the mirror tests.
 */
describe('truncation flag wiring', () => {
    const readSource = (...segments: string[]) =>
        readFileSync(resolve(__dirname, '..', '..', '..', ...segments), 'utf8');
    const kernelSource = readSource('app', 'visual-kernel.ts');
    const syncSource = readSource('lib', 'state', 'sync.ts');

    it('works the flag out from the incoming data view', () => {
        expect(kernelSource).toMatch(/isDataViewTruncated\(/);
    });

    it('stores the flag in both calls that store rows', () => {
        const callsWithFlag =
            kernelSource.match(
                /setDataset\(\{\s*\.\.\.getMappedDataset\([^)]*\),\s*isTruncated\s*\}\);/g
            ) ?? [];
        expect(callsWithFlag).toHaveLength(2);
    });

    it('hands the flag to the viewer in the same payload as the rows', () => {
        expect(syncSource).toMatch(
            /updateDataset\(\{\s*dataset: \{\s*fields,\s*values,\s*isTruncated\s*\}\s*\}\);/
        );
    });
});
```

Run: `npm exec -w @deneb-viz/powerbi-host -- vitest run src/lib/dataset/__test__/dataset-facts-wiring.test.ts`
Expected: FAIL, all three tests.

- [ ] **Step 7: Hold the flag in the host's dataset slice**

In `packages/powerbi-host/src/state/dataset.ts`:

Add `isTruncated: boolean;` to `DatasetSlice`, after `isFetchingAdditional: boolean;`.

Replace the `SetDatasetPayload` type with:

```ts
/** The dataset as mapped from a data view. */
export type MappedDatasetPayload = {
    fields: DatasetFields<AugmentedMetadataField>;
    hasDrilldown: boolean;
    hasHighlights: boolean;
    rowsLoaded: number;
    values: VegaDatum[];
};

export type SetDatasetPayload = MappedDatasetPayload & {
    /**
     * True when the host has more rows than `values` holds. It is part of
     * this payload so that it is always stored with the rows it describes;
     * nothing else writes it.
     */
    isTruncated: boolean;
};
```

Add `isTruncated: false,` to the slice's initial state, after `isFetchingAdditional: false,`.

In `packages/powerbi-host/src/lib/dataset/processing.ts`, the mapper does not know about truncation. Change its import and its two return types:

```ts
import {
    type DatasetSlice,
    type MappedDatasetPayload
} from '../../state/dataset';
```

- `const getEmptyDataset = (): SetDatasetPayload => ({` becomes `const getEmptyDataset = (): MappedDatasetPayload => ({`
- the return type of `getMappedDataset`, `): SetDatasetPayload => {`, becomes `): MappedDatasetPayload => {`

- [ ] **Step 8: Store the flag wherever the kernel stores rows**

In `packages/powerbi-host/src/app/visual-kernel.ts`:

Add `isDataViewTruncated,` to the import from `'../lib/dataset'`, after `hasDataViewChanged,`.

Add this property to the `DatasetUpdateContext` type, after `isInitialSegment: boolean;`:

```ts
/**
 * Whether the host has more rows than the incoming data view holds.
 * The handlers that store rows store this with them.
 */
isTruncated: boolean;
```

In `gatherDatasetUpdateContext`, add after the `canFetchMore` constant:

```ts
const isTruncated = isDataViewTruncated(options?.dataViews?.[0]?.metadata);
```

and replace the method's return statement with:

```ts
return {
    action,
    categorical,
    locale,
    isInitialSegment,
    isTruncated,
    setDataset,
    setIsFetchingAdditional
};
```

In `handleFetchMore`, replace the destructuring of `context` with:

```ts
const {
    categorical,
    isTruncated,
    locale,
    setDataset,
    setIsFetchingAdditional
} = context;
```

and replace its `setDataset` call with:

```ts
// The host declined while still reporting more rows, so
// `isTruncated` is true here.
setDataset({
    ...getMappedDataset(categorical, locale, this.#hostFeatureFlags),
    isTruncated
});
```

In `handleNormalFinalise`, replace the destructuring of `context` with:

```ts
const {
    categorical,
    isTruncated,
    locale,
    setDataset,
    setIsFetchingAdditional
} = context;
```

and replace its `setDataset` call with:

```ts
setDataset({
    ...getMappedDataset(categorical, locale, this.#hostFeatureFlags),
    isTruncated
});
```

In the doc comment of `handleRecoverInterruptedFetch`, add this sentence at the end of the first paragraph:

```ts
     * The truncation flag is not touched either: it describes the rows that
     * are kept, not the re-sent window.
```

- [ ] **Step 9: Hand the flag to the viewer**

In `packages/powerbi-host/src/lib/state/sync.ts`, in `subscribeDataset`, replace the body of the listener with:

```ts
const { fields, values, isTruncated } = useDenebVisualState.getState().dataset;

logDebug(
    '[StoreSynchronization] Dataset version changed, syncing to app-core store...',
    { version }
);

const { updateDataset } = getDenebState();
updateDataset({
    dataset: {
        fields,
        values,
        isTruncated
    }
});
```

- [ ] **Step 10: Run the tests to verify they pass**

Run: `npx prettier --write packages/powerbi-host/src`

Run: `npm run test -w @deneb-viz/powerbi-host`
Expected: PASS for the whole package, including the three wiring tests.

Run: `npm run build -w @deneb-viz/powerbi-host`
Expected: exits with no TypeScript error.

- [ ] **Step 11: Commit**

```bash
git add packages/powerbi-host/src
git commit -m "feat(powerbi-host): record whether Power BI has more rows than it delivered (#813)"
```

---

### Task 6: Documentation and the full check

**Files:**

- Modify: `CLAUDE.md`

- [ ] **Step 1: Describe the feature in `CLAUDE.md`**

Add this section directly before the `### Build System Architecture` heading:

```markdown
### Dataset Facts Signal

Every spec gets a `denebData` signal (a param in Vega-Lite) that describes each dataset as the host delivered it, before any transform in the spec. It has one entry today, `denebData.dataset`, with `isTruncated` and `rowCount`.

- **Declared at parse time:** `patchVegaSpec` and `patchVegaLiteSpec` add it with the facts of an empty, complete dataset. `parseSpec` runs Vega's parser, which rejects an expression that reads an unknown signal, so the signal has to exist before a view does.
- **The author's own wins:** a spec that defines a top-level `denebData` signal keeps it, and so does a Vega-Lite spec with a param of that name in any view (`definesDenebData`). Vega-Lite can compile a nested view's param into a top-level signal, so adding Deneb's beside it would give the compiled spec two signals of one name. `ParsedSpec.patchedDenebData` records whether Deneb added the signal, by comparing the spec as written with the patched spec. Deneb never writes to one it did not add.
- **Set with the rows:** a new view gets the facts in `VegaEmbed`'s spec memo, in the step that calls `patchSpecWithData`. An update in place writes the rows and the facts together, as the run that applies them starts (`performIncrementalUpdate`). Anything written before the run is requested could be picked up by an earlier run that is still waiting, which would draw new rows with old facts.
- **`rowCount`:** the length of the values the viewer holds. The host does not send it.
- **`isTruncated`:** Power BI sets `metadata.segment` on a data view that is one window of a larger result (`isDataViewTruncated`). That covers a full window with more rows behind it, and a fetch that Power BI declines to continue. A window that holds every row is not truncated, however many rows it has.
- **Stored only with rows:** `setDataset` is the one thing that writes the flag in the visual store. The branch that keeps the rows Deneb holds (`handleRecoverInterruptedFetch`) does not call it, because Power BI can re-send a first window marked as partial while the store holds the full set.
- **Travels in the dataset payload:** `TabularDatasetInput.isTruncated` is optional, and a host that leaves it out gets `false`.
- **Slow-changing facts only:** Vega re-evaluates every expression that reads `denebData` when any entry changes. Anything that changes without new data arriving, such as selection state, stays out, and `denebContainer` stays a signal of its own because it changes on scroll and resize.
- **A view with no `dataset`:** Vega-Lite leaves out a data source that nothing uses, so a Vega-Lite spec with no marks yet, such as a new blank one, has a view with no `dataset`. The viewer gives such a view no new rows, but it still writes the facts to it (`writeDatasetFacts`), because the spec can read them.
- **When the Power BI API version is raised:** repeat the row count check in Desktop. Tables of 29,999, 30,000 and 30,001 rows should give `isTruncated` false, false and true.
```

- [ ] **Step 2: Run the full check**

Run: `cd /C/Repos/deneb && npm run ci:local`
Expected: every step passes. It builds each package, runs every test, lints and checks formatting.

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: describe the denebData signal (#813)"
```

---

## Checks in Power BI

These are done by hand and are not part of the tasks above. Package an alpha build with `npm run package-alpha`.

**The model.** Four calculated tables, each with one column:

```dax
Rows 29999 = GENERATESERIES(1, 29999)
Rows 30000 = GENERATESERIES(1, 30000)
Rows 30001 = GENERATESERIES(1, 30001)
Rows 45000 = GENERATESERIES(1, 45000)
```

Set each `Value` column to **Don't summarize**.

**The spec.** A Vega spec that shows all three facts:

```json
{
    "$schema": "https://vega.github.io/schema/vega/v6.json",
    "data": [{ "name": "dataset" }],
    "marks": [
        {
            "type": "text",
            "encode": {
                "update": {
                    "x": { "value": 10 },
                    "y": { "value": 30 },
                    "fontSize": { "value": 20 },
                    "text": {
                        "signal": "'rows ' + denebData.dataset.rowCount + (denebData.dataset.isTruncated ? ' - more rows exist' : ' - complete') + (denebData.dataset.exceedsSafeRowLimit ? ' - over the row limit' : '')"
                    }
                }
            }
        }
    ]
}
```

**Desktop, Override row limit off:**

| Table      | Expected text                  |
| ---------- | ------------------------------ |
| Rows 29999 | `rows 29999 - complete`        |
| Rows 30000 | `rows 30000 - complete`        |
| Rows 30001 | `rows 30000 - more rows exist` |

**Desktop, Override row limit on:**

| Table      | Expected text                                |
| ---------- | -------------------------------------------- |
| Rows 30000 | `rows 30000 - complete`                      |
| Rows 30001 | `rows 30001 - complete - over the row limit` |
| Rows 45000 | `rows 45000 - complete - over the row limit` |

**Editor.** With Rows 45000 and the override on, open the advanced editor. The text stays `rows 45000 - complete - over the row limit`, and the Signals pane lists `denebData` with the same values.

**Turning the override off again.** With Rows 45000, switch the override off. Expected text: `rows 30000 - more rows exist`, with no row limit note.

**Blank Vega-Lite spec.** With the default blank spec, `{"data": {"name": "dataset"}, "layer": []}`, and the Signals pane open, switch the field between summarised and not summarised. The `denebData` row follows the data each time, without reopening the editor.

**Filtering.** Add a `filter` transform to `dataset` that keeps `datum.Value <= 10`. The text does not change.

**The author's own signal.** Add `"signals": [{ "name": "denebData", "value": "mine" }]` to the spec and change the mark's `text` to `{ "signal": "denebData" }`. Expected text: `mine`. Change the table and the text stays `mine`.

**Deneb Runtime.** Export the spec as a template from Deneb and import it into Deneb Runtime, with Rows 30001 and the override off. Expected: `rows 30000 - more rows exist`.

**Power BI Service.** Publish the report and repeat the two Desktop tables. The Service has not been tested yet.
