import { describe, expect, it, vi } from 'vitest';
import type { View } from 'vega';
import {
    performIncrementalUpdate,
    resolveDataChangeAction,
    resolveDataChangeGate,
    shouldAdvancePrevValues,
    writeDatasetFacts,
    type DataChangeGate
} from '../incremental-update';

// incremental-update.ts imports only `logDebug` from this module.
vi.mock('@deneb-viz/utils/logging', () => ({
    logDebug: vi.fn()
}));

type Deferred = {
    promise: Promise<unknown>;
    resolve: (value?: unknown) => void;
    reject: (reason?: unknown) => void;
};

/**
 * Build a minimal fake Vega `View` whose `runAsync()` returns a controllable
 * deferred each call, so a test can hold an update "in flight" and settle it
 * deterministically. `error` is a plain read/write property matching the
 * `ViewWithError` shape the module casts to.
 */
const makeFakeView = (originalError?: (err: Error) => void) => {
    const deferreds: Deferred[] = [];
    const view = {
        error: originalError,
        data: vi.fn(),
        signal: vi.fn(),
        runAsync: vi.fn((_encode?: string, prerun?: () => void) => {
            // Vega reports a throw from the callback it runs as a run starts
            // through `view.error`, and carries on with the run.
            try {
                prerun?.();
            } catch (error) {
                view.error?.(error as Error);
            }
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
    return { view, deferreds };
};

/** Flush microtasks + the current macrotask so `.then`/`.catch` chains run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const asView = (view: unknown) => view as unknown as View;

describe('performIncrementalUpdate — happy path', () => {
    it('applies a single data update and restores the original error handler on success', async () => {
        const trueOriginal = vi.fn();
        const { view, deferreds } = makeFakeView(trueOriginal);
        const onFailure = vi.fn();
        const onSuccess = vi.fn();

        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            onFailure,
            onSuccess
        });

        expect(view.data).toHaveBeenCalledTimes(1);
        expect(view.data).toHaveBeenCalledWith('dataset', [{ a: 1 }]);
        expect(view.runAsync).toHaveBeenCalledTimes(1);
        // Override installed (not the original) while the update is in flight.
        expect(view.error).not.toBe(trueOriginal);

        deferreds[0].resolve(view);
        await flush();

        expect(onSuccess).toHaveBeenCalledTimes(1);
        expect(onFailure).not.toHaveBeenCalled();
        expect(view.error).toBe(trueOriginal);
    });
});

describe('performIncrementalUpdate — dataset facts', () => {
    it('writes the facts to denebData in the run that applies the values', async () => {
        const { view, deferreds } = makeFakeView();
        const callOrder: string[] = [];
        view.data.mockImplementation(() => callOrder.push('data'));
        view.signal.mockImplementation(() => callOrder.push('signal'));

        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            datasetFacts: {
                isTruncated: true,
                mayTruncateOnExport: false,
                rowCount: 1
            },
            onFailure: vi.fn(),
            onSuccess: vi.fn()
        });

        expect(view.signal).toHaveBeenCalledWith('denebData', {
            dataset: {
                isTruncated: true,
                mayTruncateOnExport: false,
                rowCount: 1
            }
        });
        expect(view.runAsync).toHaveBeenCalledTimes(1);
        expect(callOrder).toEqual(['data', 'signal']);

        deferreds[0].resolve(view);
        await flush();
    });

    it('writes the values and the facts only as the run starts, not when the update is requested', () => {
        let startRun: (() => void) | undefined;
        const view = {
            error: undefined,
            data: vi.fn(),
            signal: vi.fn(),
            // A run queued behind another one: the callback given for the
            // start of the run is held until the test calls it.
            runAsync: vi.fn((_encode?: string, prerun?: () => void) => {
                startRun = prerun;
                return new Promise<unknown>(() => {});
            })
        };

        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            datasetFacts: {
                isTruncated: false,
                mayTruncateOnExport: false,
                rowCount: 1
            },
            onFailure: vi.fn(),
            onSuccess: vi.fn()
        });

        expect(view.data).not.toHaveBeenCalled();
        expect(view.signal).not.toHaveBeenCalled();

        startRun?.();

        expect(view.data).toHaveBeenCalledWith('dataset', [{ a: 1 }]);
        expect(view.signal).toHaveBeenCalledWith('denebData', {
            dataset: {
                isTruncated: false,
                mayTruncateOnExport: false,
                rowCount: 1
            }
        });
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
        const { view, deferreds } = makeFakeView();
        view.signal.mockImplementation(() => {
            throw new Error('Unrecognized signal name: "denebData"');
        });
        const onFailure = vi.fn();
        const onSuccess = vi.fn();

        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            datasetFacts: {
                isTruncated: false,
                mayTruncateOnExport: false,
                rowCount: 1
            },
            onFailure,
            onSuccess
        });
        deferreds[0].resolve(view);
        await flush();

        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(onFailure.mock.calls[0][0]).toBe(
            'internal Vega error during update'
        );
        expect(onSuccess).not.toHaveBeenCalled();
    });
});

describe('performIncrementalUpdate — serialization (M7 overlap / revert-check)', () => {
    it('defers a second update that overlaps the first, leaving the TRUE original handler installed', async () => {
        const trueOriginal = vi.fn();
        const { view, deferreds } = makeFakeView(trueOriginal);
        const onFailure1 = vi.fn();
        const onSuccess1 = vi.fn();
        const onFailure2 = vi.fn();
        const onSuccess2 = vi.fn();

        // Update 1 starts; its runAsync() stays pending.
        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            onFailure: onFailure1,
            onSuccess: onSuccess1
        });
        // Update 2 arrives while update 1's runAsync() is still pending.
        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 2 }],
            onFailure: onFailure2,
            onSuccess: onSuccess2
        });

        // Serialized: update 2 must not have installed a second override or run
        // the view — it defers to a re-compile via onFailure. (On the pre-fix
        // code, runAsync is called twice here.)
        expect(view.runAsync).toHaveBeenCalledTimes(1);
        expect(onFailure2).toHaveBeenCalledTimes(1);
        expect(onFailure2).toHaveBeenCalledWith(
            expect.stringContaining('concurrent'),
            null
        );

        // Settle both runs (guard deferreds[1] so the assertion is meaningful
        // on the pre-fix path too, where update 2 also ran).
        deferreds[0].resolve(view);
        await flush();
        if (deferreds[1]) {
            deferreds[1].resolve(view);
            await flush();
        }

        expect(onSuccess1).toHaveBeenCalledTimes(1);
        // The corruption this guards: on the pre-fix code update 1's override is
        // left permanently installed. With serialization + token-checked
        // restore, the true original handler is what remains.
        expect(view.error).toBe(trueOriginal);
    });
});

describe('performIncrementalUpdate — failure fallbacks', () => {
    it('falls back on an internal Vega error surfaced via the error handler', async () => {
        const trueOriginal = vi.fn();
        const { view, deferreds } = makeFakeView(trueOriginal);
        const onFailure = vi.fn();
        const onSuccess = vi.fn();

        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            onFailure,
            onSuccess
        });

        // Simulate Vega routing a dataflow error through the (overridden)
        // handler during runAsync().
        (view.error as (err: Error) => void)(new Error('transform failed'));
        // Original handler still invoked (logging preserved).
        expect(trueOriginal).toHaveBeenCalledTimes(1);

        deferreds[0].resolve(view);
        await flush();

        expect(onSuccess).not.toHaveBeenCalled();
        expect(onFailure).toHaveBeenCalledWith(
            'internal Vega error during update',
            'transform failed'
        );
        expect(view.error).toBe(trueOriginal);
    });

    it('falls back when runAsync rejects', async () => {
        const trueOriginal = vi.fn();
        const { view, deferreds } = makeFakeView(trueOriginal);
        const onFailure = vi.fn();
        const onSuccess = vi.fn();

        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            onFailure,
            onSuccess
        });

        deferreds[0].reject(new Error('async fail'));
        await flush();

        expect(onSuccess).not.toHaveBeenCalled();
        expect(onFailure).toHaveBeenCalledWith(
            'runAsync rejected',
            'async fail'
        );
        expect(view.error).toBe(trueOriginal);
    });

    it('falls back when the values cannot be written as the run starts, and releases the in-flight lock', async () => {
        const trueOriginal = vi.fn();
        const { view, deferreds } = makeFakeView(trueOriginal);
        view.data = vi.fn(() => {
            throw new Error('data boom');
        });
        const onFailure = vi.fn();

        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 1 }],
            onFailure,
            onSuccess: vi.fn()
        });

        // The throw is reported through `view.error`, and the failure is
        // acted on when the run settles.
        expect(onFailure).not.toHaveBeenCalled();
        deferreds[0].resolve(view);
        await flush();

        expect(onFailure).toHaveBeenCalledWith(
            'internal Vega error during update',
            'data boom'
        );
        expect(trueOriginal).toHaveBeenCalledTimes(1);
        expect(view.error).toBe(trueOriginal);

        // The in-flight lock must have been released so a subsequent update on
        // the same view is NOT wrongly treated as an overlap.
        view.data = vi.fn();
        const onSuccess2 = vi.fn();
        performIncrementalUpdate({
            view: asView(view),
            values: [{ a: 2 }],
            onFailure: vi.fn(),
            onSuccess: onSuccess2
        });
        expect(view.runAsync).toHaveBeenCalledTimes(2);

        deferreds[1].resolve(view);
        await flush();
        expect(onSuccess2).toHaveBeenCalledTimes(1);
    });

    it('falls back synchronously when the values cannot be copied, and never requests a run', () => {
        const { view } = makeFakeView();
        const onFailure = vi.fn();

        performIncrementalUpdate({
            view: asView(view),
            // A function cannot be cloned, so copying the values throws.
            values: [{ a: () => 1 }],
            onFailure,
            onSuccess: vi.fn()
        });

        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(onFailure.mock.calls[0][0]).toBe('exception during update');
        expect(view.runAsync).not.toHaveBeenCalled();
    });
});

describe('writeDatasetFacts', () => {
    it('writes the facts as a run starts and leaves the data alone', () => {
        const { view } = makeFakeView();

        writeDatasetFacts(asView(view), {
            isTruncated: true,
            mayTruncateOnExport: false,
            rowCount: 29999
        });

        expect(view.runAsync).toHaveBeenCalledTimes(1);
        expect(view.signal).toHaveBeenCalledWith('denebData', {
            dataset: {
                isTruncated: true,
                mayTruncateOnExport: false,
                rowCount: 29999
            }
        });
        expect(view.data).not.toHaveBeenCalled();
    });

    it('holds the write until the run starts', () => {
        let startRun: (() => void) | undefined;
        const view = {
            signal: vi.fn(),
            // A run queued behind another one: the callback given for the
            // start of the run is held until the test calls it.
            runAsync: vi.fn((_encode?: string, prerun?: () => void) => {
                startRun = prerun;
                return new Promise<unknown>(() => {});
            })
        };

        writeDatasetFacts(asView(view), {
            isTruncated: false,
            mayTruncateOnExport: false,
            rowCount: 3
        });
        expect(view.signal).not.toHaveBeenCalled();

        startRun?.();
        expect(view.signal).toHaveBeenCalledWith('denebData', {
            dataset: {
                isTruncated: false,
                mayTruncateOnExport: false,
                rowCount: 3
            }
        });
    });

    it('contains a run that fails, so nothing is left unhandled', async () => {
        const { view, deferreds } = makeFakeView();

        writeDatasetFacts(asView(view), {
            isTruncated: false,
            mayTruncateOnExport: false,
            rowCount: 1
        });
        deferreds[0].reject(new Error('run failed'));
        await flush();

        expect(view.runAsync).toHaveBeenCalledTimes(1);
    });
});

describe('resolveDataChangeAction (L3 routing)', () => {
    it("returns 'ignore' when the dataset is absent (inline/remote data)", () => {
        expect(resolveDataChangeAction('absent', true, 10, 500)).toBe('ignore');
    });

    it("returns 'recompile' when the dataset lookup failed, even for a small enabled update", () => {
        expect(resolveDataChangeAction('error', true, 1, 500)).toBe(
            'recompile'
        );
    });

    it("returns 'incremental' for a present dataset within threshold when enabled", () => {
        expect(resolveDataChangeAction('present', true, 100, 500)).toBe(
            'incremental'
        );
    });

    it("returns 'recompile' for a present dataset when incremental updates are disabled", () => {
        expect(resolveDataChangeAction('present', false, 10, 500)).toBe(
            'recompile'
        );
    });

    it("returns 'recompile' for a present dataset above the threshold", () => {
        expect(resolveDataChangeAction('present', true, 501, 500)).toBe(
            'recompile'
        );
    });

    it('treats the threshold as inclusive (row count == threshold stays incremental)', () => {
        expect(resolveDataChangeAction('present', true, 500, 500)).toBe(
            'incremental'
        );
    });
});

describe('resolveDataChangeGate (defect C1 activation + defect #7 deferral)', () => {
    const active = {
        isActive: true,
        viewReady: true,
        hasView: true
    };

    it("returns 'initialize' on the first observation (null baseline)", () => {
        expect(
            resolveDataChangeGate({
                prevValues: null,
                values: [{ a: 1 }],
                ...active
            })
        ).toBe('initialize');
    });

    it("returns 'unchanged' when the values reference is identical", () => {
        const values = [{ a: 1 }];
        expect(
            resolveDataChangeGate({ prevValues: values, values, ...active })
        ).toBe('unchanged');
    });

    it("returns 'inactive' when this instance is not the live one, even with a changed reference", () => {
        expect(
            resolveDataChangeGate({
                prevValues: [{ a: 1 }],
                values: [{ a: 2 }],
                isActive: false,
                viewReady: true,
                hasView: true
            })
        ).toBe('inactive');
    });

    it("returns 'defer' when the view is mid-embed (viewReady false)", () => {
        expect(
            resolveDataChangeGate({
                prevValues: [{ a: 1 }],
                values: [{ a: 2 }],
                isActive: true,
                viewReady: false,
                hasView: true
            })
        ).toBe('defer');
    });

    it("returns 'no-view' when active and ready but no view is bound", () => {
        expect(
            resolveDataChangeGate({
                prevValues: [{ a: 1 }],
                values: [{ a: 2 }],
                isActive: true,
                viewReady: true,
                hasView: false
            })
        ).toBe('no-view');
    });

    it("returns 'act' when active, ready, bound, and the reference changed", () => {
        expect(
            resolveDataChangeGate({
                prevValues: [{ a: 1 }],
                values: [{ a: 2 }],
                ...active
            })
        ).toBe('act');
    });

    it('an inactive instance never reaches an action (defect C1: no side effects)', () => {
        const gate = resolveDataChangeGate({
            prevValues: [{ a: 1 }],
            values: [{ a: 2 }],
            isActive: false,
            viewReady: true,
            hasView: true
        });
        expect(gate).toBe('inactive');
        expect(shouldAdvancePrevValues(gate)).toBe(false);
    });

    it('an update landing mid-embed is deferred, then applied once viewReady flips (defect #7)', () => {
        const prevValues = [{ a: 1 }];
        const values = [{ a: 2 }];

        // Update lands while the view is still embedding.
        const deferred = resolveDataChangeGate({
            prevValues,
            values,
            isActive: true,
            viewReady: false,
            hasView: true
        });
        expect(deferred).toBe('defer');
        // Baseline is NOT advanced, so the SAME values are re-evaluated later.
        expect(shouldAdvancePrevValues(deferred)).toBe(false);

        // Embed completes -> viewReady flips true, effect re-runs with the
        // unchanged baseline and the same values: now the update is applied.
        const applied = resolveDataChangeGate({
            prevValues,
            values,
            isActive: true,
            viewReady: true,
            hasView: true
        });
        expect(applied).toBe('act');
        expect(shouldAdvancePrevValues(applied)).toBe(true);
    });
});

describe('shouldAdvancePrevValues', () => {
    const advancing: DataChangeGate[] = ['initialize', 'act'];
    const notAdvancing: DataChangeGate[] = [
        'unchanged',
        'inactive',
        'defer',
        'no-view'
    ];

    it('advances the baseline only for initialize and act', () => {
        for (const gate of advancing) {
            expect(shouldAdvancePrevValues(gate)).toBe(true);
        }
        for (const gate of notAdvancing) {
            expect(shouldAdvancePrevValues(gate)).toBe(false);
        }
    });
});
