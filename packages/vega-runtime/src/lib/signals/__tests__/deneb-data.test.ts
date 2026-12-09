import { describe, expect, it } from 'vitest';
import {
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
            mayTruncateOnExport: false,
            rowCount: 30000
        });
        expect(Object.keys(value)).toEqual([DATASET_DEFAULT_NAME]);
        expect(value.dataset).toEqual({
            isTruncated: true,
            mayTruncateOnExport: false,
            rowCount: 30000
        });
    });

    it('carries whether an export may show fewer rows than the dataset holds', () => {
        const value = getDenebDataSignalValue({
            isTruncated: false,
            mayTruncateOnExport: true,
            rowCount: 45000
        });
        expect(value.dataset).toEqual({
            isTruncated: false,
            mayTruncateOnExport: true,
            rowCount: 45000
        });
    });

    it('copies the facts, so a later change to the input does not reach the signal', () => {
        const facts = {
            isTruncated: false,
            mayTruncateOnExport: false,
            rowCount: 5
        };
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
        expect(getDenebDataSignal().value).toEqual({
            dataset: {
                isTruncated: false,
                mayTruncateOnExport: false,
                rowCount: 0
            }
        });
    });

    it('carries the facts it is given', () => {
        expect(
            getDenebDataSignal({
                isTruncated: true,
                mayTruncateOnExport: false,
                rowCount: 12
            }).value
        ).toEqual({
            dataset: {
                isTruncated: true,
                mayTruncateOnExport: false,
                rowCount: 12
            }
        });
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
        expect(definesDenebData({ signals: null })).toBe(false);
        expect(definesDenebData({ params: [null, 'denebData'] })).toBe(false);
    });

    it('is true for a Vega-Lite param of that name in a nested view', () => {
        expect(
            definesDenebData({
                layer: [
                    { mark: 'bar' },
                    { params: [{ name: 'denebData' }], mark: 'point' }
                ]
            })
        ).toBe(true);
        expect(
            definesDenebData({
                hconcat: [
                    { spec: { layer: [{ params: [{ name: 'denebData' }] }] } }
                ]
            })
        ).toBe(true);
    });

    it('is false for a signal of that name inside a Vega group mark, which is scoped to the group', () => {
        expect(
            definesDenebData({
                marks: [
                    {
                        type: 'group',
                        signals: [{ name: 'denebData', value: 1 }]
                    }
                ]
            })
        ).toBe(false);
    });

    it('is false for a spec that is not an object', () => {
        expect(definesDenebData(null)).toBe(false);
        expect(definesDenebData(5)).toBe(false);
        expect(definesDenebData('denebData')).toBe(false);
    });
});

describe('patchSpecWithDenebData', () => {
    it('replaces the value of an entry whoever wrote it, and keeps its other properties', () => {
        const spec = {
            signals: [{ name: 'denebData', value: 'mine', description: 'kept' }]
        };
        const patched = patchSpecWithDenebData(spec, {
            isTruncated: false,
            mayTruncateOnExport: false,
            rowCount: 3
        });
        expect(patched.signals).toEqual([
            {
                name: 'denebData',
                value: {
                    dataset: {
                        isTruncated: false,
                        mayTruncateOnExport: false,
                        rowCount: 3
                    }
                },
                description: 'kept'
            }
        ]);
    });

    it('replaces the value of the signal in a Vega spec without changing the input', () => {
        const spec = {
            signals: [{ name: 'other', value: 1 }, getDenebDataSignal()]
        };
        const patched = patchSpecWithDenebData(spec, {
            isTruncated: true,
            mayTruncateOnExport: false,
            rowCount: 30000
        });
        expect(patched.signals).toEqual([
            { name: 'other', value: 1 },
            {
                name: 'denebData',
                value: {
                    dataset: {
                        isTruncated: true,
                        mayTruncateOnExport: false,
                        rowCount: 30000
                    }
                }
            }
        ]);
        expect(patched).not.toBe(spec);
        expect(spec.signals[1].value).toEqual({
            dataset: {
                isTruncated: false,
                mayTruncateOnExport: false,
                rowCount: 0
            }
        });
    });

    it('replaces the value of the param in a Vega-Lite spec', () => {
        const spec = { params: [getDenebDataSignal()], mark: 'bar' };
        const patched = patchSpecWithDenebData(spec, {
            isTruncated: false,
            mayTruncateOnExport: false,
            rowCount: 7
        });
        expect(patched.params).toEqual([
            {
                name: 'denebData',
                value: {
                    dataset: {
                        isTruncated: false,
                        mayTruncateOnExport: false,
                        rowCount: 7
                    }
                }
            }
        ]);
        expect(patched.mark).toBe('bar');
    });

    it('returns the input when only a nested view has an entry of that name', () => {
        const spec = {
            layer: [{ params: [{ name: 'denebData', value: 3 }] }]
        };
        expect(
            patchSpecWithDenebData(spec, {
                isTruncated: true,
                mayTruncateOnExport: false,
                rowCount: 1
            })
        ).toBe(spec);
    });

    it('returns the input when the spec has no denebData entry', () => {
        const spec = { signals: [{ name: 'other', value: 1 }] };
        expect(
            patchSpecWithDenebData(spec, {
                isTruncated: true,
                mayTruncateOnExport: false,
                rowCount: 1
            })
        ).toBe(spec);
    });
});
