/**
 * Facts about one dataset as the host delivered it, before any transform in
 * the spec.
 */
export interface DenebDatasetFacts {
    /** True when the host has more rows for this dataset than it delivered. */
    isTruncated: boolean;
    /**
     * True when an export of what the host shows may hold fewer rows than
     * were delivered here. That is so when the host delivered more rows than
     * it supplies in one request: the rest arrive only because more were
     * asked for, and an export may not wait for them.
     */
    mayTruncateOnExport: boolean;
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
    mayTruncateOnExport: false,
    rowCount: 0
};

/**
 * Build the value of the `denebData` signal from the facts of the main
 * dataset.
 */
export const getDenebDataSignalValue = (
    facts: DenebDatasetFacts
): DenebDataSignal => ({
    dataset: {
        isTruncated: facts.isTruncated,
        mayTruncateOnExport: facts.mayTruncateOnExport,
        rowCount: facts.rowCount
    }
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Whether a spec has an entry named `denebData` in its own top-level
 * `signals` (Vega) or `params` (Vega-Lite) list.
 */
const hasTopLevelDenebData = (spec: unknown): boolean =>
    isRecord(spec) &&
    (hasDenebDataEntry(spec.signals) || hasDenebDataEntry(spec.params));

/**
 * The properties under which a Vega-Lite view holds other views. Each of
 * those views can declare params of its own.
 */
const VEGA_LITE_NESTED_VIEW_KEYS = [
    'layer',
    'concat',
    'hconcat',
    'vconcat',
    'spec'
];

/**
 * Whether a Vega-Lite view, or any view nested in it, declares a param named
 * `denebData`.
 */
const hasDenebDataParamInAnyView = (view: unknown): boolean => {
    if (Array.isArray(view)) {
        return view.some(hasDenebDataParamInAnyView);
    }
    if (!isRecord(view)) {
        return false;
    }
    return (
        hasDenebDataEntry(view.params) ||
        VEGA_LITE_NESTED_VIEW_KEYS.some((key) =>
            hasDenebDataParamInAnyView(view[key])
        )
    );
};

/**
 * Whether the author of a spec has taken the name `denebData`: as a
 * top-level signal (Vega), or as a param of any view (Vega-Lite).
 *
 * Vega-Lite can compile a param of a nested view into a top-level signal, so
 * a param of that name anywhere in the spec would clash with one Deneb added.
 * A signal inside a Vega group mark is scoped to its group and does not
 * clash, so nested Vega signals are not looked at. A spec that is not an
 * object defines nothing.
 */
export const definesDenebData = (spec: unknown): boolean =>
    hasTopLevelDenebData(spec) || hasDenebDataParamInAnyView(spec);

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
    if (!hasTopLevelDenebData(spec)) {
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
