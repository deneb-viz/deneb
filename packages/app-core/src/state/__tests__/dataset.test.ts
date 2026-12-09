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
            isTruncated: false,
            mayTruncateOnExport: false
        });
    });

    it('stores whether an export may show fewer rows in the same write as the rows', () => {
        const { getState } = makeSliceHarness();
        getState().updateDataset({
            dataset: {
                fields: ['a'],
                values: [{ a: 1 }, { a: 2 }],
                mayTruncateOnExport: true
            }
        });
        expect(getState().dataset.values).toEqual([{ a: 1 }, { a: 2 }]);
        expect(getState().dataset.mayTruncateOnExport).toBe(true);
    });

    it('treats a dataset from a host that leaves the export flag out as one that exports in full', () => {
        const { getState } = makeSliceHarness();
        getState().updateDataset({
            dataset: { fields: ['a'], values: [{ a: 1 }] }
        });
        expect(getState().dataset.mayTruncateOnExport).toBe(false);
    });

    it('clears the export flag when a dataset that exports in full follows one that may not', () => {
        const { getState } = makeSliceHarness();
        getState().updateDataset({
            dataset: {
                fields: ['a'],
                values: [{ a: 1 }],
                mayTruncateOnExport: true
            }
        });
        getState().updateDataset({
            dataset: { fields: ['a'], values: [{ a: 1 }] }
        });
        expect(getState().dataset.mayTruncateOnExport).toBe(false);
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
