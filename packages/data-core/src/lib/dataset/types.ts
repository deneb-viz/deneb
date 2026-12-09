import type { DatasetFields, DatasetFieldsInput } from '../field/types';
import type { VegaDatum } from '../value/types';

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
    /**
     * True when an export of what the host shows may hold fewer rows than
     * `values` does.
     */
    mayTruncateOnExport: boolean;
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
     * always supplies every row can leave it out. It describes `values`, so
     * supply it with the array it describes: a change of flag reaches a view
     * only when `values` is a new array.
     */
    isTruncated?: boolean;
    /**
     * True when an export of what the host shows may hold fewer rows than
     * `values` does. A host whose exports always carry every row can leave
     * it out. Like `isTruncated`, it describes `values` and reaches a view
     * only with a new array.
     */
    mayTruncateOnExport?: boolean;
};
