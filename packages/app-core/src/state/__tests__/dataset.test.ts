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
            exceedsSafeRowLimit: false,
            isTruncated: false
        });
    });

    it('stores whether the rows exceed the row limit in the same write as the rows', () => {
        const { getState } = makeSliceHarness();
        getState().updateDataset({
            dataset: {
                fields: ['a'],
                values: [{ a: 1 }, { a: 2 }],
                exceedsSafeRowLimit: true
            }
        });
        expect(getState().dataset.values).toEqual([{ a: 1 }, { a: 2 }]);
        expect(getState().dataset.exceedsSafeRowLimit).toBe(true);
    });

    it('treats a dataset from a host that names no row limit as within it', () => {
        const { getState } = makeSliceHarness();
        getState().updateDataset({
            dataset: { fields: ['a'], values: [{ a: 1 }] }
        });
        expect(getState().dataset.exceedsSafeRowLimit).toBe(false);
    });

    it('clears the row limit flag when a dataset within the limit follows one over it', () => {
        const { getState } = makeSliceHarness();
        getState().updateDataset({
            dataset: {
                fields: ['a'],
                values: [{ a: 1 }],
                exceedsSafeRowLimit: true
            }
        });
        getState().updateDataset({
            dataset: { fields: ['a'], values: [{ a: 1 }] }
        });
        expect(getState().dataset.exceedsSafeRowLimit).toBe(false);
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
