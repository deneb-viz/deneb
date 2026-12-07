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
const DEFAULT_DENEB_DATASET_FACTS: Readonly<DenebDatasetFacts> = {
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
 * as for `denebContainer`. A spec that is not an object defines nothing.
 */
export const definesDenebData = (spec: unknown): boolean => {
    if (typeof spec !== 'object' || spec === null) {
        return false;
    }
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
 * Set the value of every top-level entry named `denebData` in a patched
 * spec: `spec.signals` (Vega) or `spec.params` (Vega-Lite). An entry's other
 * properties are kept. Returns the input when the spec has no such entry.
 *
 * This cannot tell who wrote an entry. Call it only when `parseSpec` reports
 * that Deneb added it (`ParsedSpec.patchedDenebData`): an entry the author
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
