import powerbi from 'powerbi-visuals-api';
import type { StateCreator } from 'zustand';

import { type DenebVisualStoreState } from './state';
import { getDisplayModeAccordingToOptions } from '../lib/state';
import { getUpdatedDatasetSelectors } from '../lib/dataset/processing';
import { type DatasetFields } from '@deneb-viz/data-core/field';
import { type VegaDatum } from '@deneb-viz/data-core/value';
import { type SelectorStatus } from '../lib/interactivity';
import { type AugmentedMetadataField } from '../lib/dataset';

export type DatasetSlice = {
    fields: DatasetFields<AugmentedMetadataField>;
    hasDrilldown: boolean;
    hasHighlights: boolean;
    isFetchingAdditional: boolean;
    isTruncated: boolean;
    shouldProcess: boolean;
    rowsLoaded: number;
    values: VegaDatum[];
    version: number;
    setDataset: (payload: SetDatasetPayload) => void;
    setIsFetchingAdditional: (payload: SetIsFetchingAdditionalPayload) => void;
    setSelectors: (selectorMap: SelectorStatus) => void;
};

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

type SetIsFetchingAdditionalPayload = {
    isFetchingAdditional: boolean;
    rowsLoaded: number;
};

export const createDatasetSlice = (): StateCreator<
    DenebVisualStoreState,
    [['zustand/devtools', never]],
    [],
    DatasetSlice
> => {
    return (set, get) => ({
        fields: {},
        hasDrilldown: false,
        hasHighlights: false,
        isFetchingAdditional: false,
        isTruncated: false,
        rowsLoaded: 0,
        shouldProcess: false,
        values: [],
        version: 0,
        setDataset: (payload: SetDatasetPayload) => {
            set(
                (state) => ({
                    dataset: {
                        ...state.dataset,
                        ...payload,
                        shouldProcess: false,
                        version: state.dataset.version + 1
                    }
                }),
                false,
                'dataset.setDataset'
            );
        },
        setIsFetchingAdditional: (payload: SetIsFetchingAdditionalPayload) => {
            const { isFetchingAdditional, rowsLoaded } = payload;
            const { mode } = get().interface;
            const { isFetchingAdditional: currentIsFetchingAdditional } =
                get().dataset;
            const newMode =
                currentIsFetchingAdditional &&
                !isFetchingAdditional &&
                mode === 'fetching'
                    ? getDisplayModeAccordingToOptions({
                          isFetchingAdditionalData: isFetchingAdditional,
                          options: get().updates.options,
                          settings: get().settings
                      })
                    : mode;
            if (newMode !== mode) {
                get().interface.setMode(newMode);
            }
            set(
                (state) => ({
                    dataset: {
                        ...state.dataset,
                        isFetchingAdditional,
                        rowsLoaded
                    }
                }),
                false,
                'dataset.setIsFetchingAdditional'
            );
        },
        setSelectors: (selectorMap: SelectorStatus) => {
            set(
                (state) => ({
                    dataset: {
                        ...state.dataset,
                        ...getUpdatedDatasetSelectors(
                            state.dataset,
                            selectorMap,
                            state.settings.vega.interactivity.enableSelection
                                .value
                        )
                    }
                }),
                false,
                'dataset.setSelectors'
            );
        }
    });
};
