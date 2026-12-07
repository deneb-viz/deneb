/**
 * Signal management for Deneb visualizations.
 * Provides the container and dataset signals, and legacy signal migration.
 */

export {
    getSignalDenebContainer,
    getDenebContainerSignalFromDimensions,
    getContainerSignalReferences,
    updateContainerInitDimensions,
    NO_PATCHED_DIMENSIONS,
    SIGNAL_DENEB_CONTAINER,
    SIGNAL_PBI_CONTAINER_LEGACY,
    type ContainerDimensions,
    type DenebContainerSignal,
    type DenebContainerSignalOptions,
    type PatchedDimensions
} from './deneb-container';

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

export {
    replaceLegacySignalReferences,
    logLegacySignalWarning,
    hasLegacySignalReferences,
    type SignalMigrationResult
} from './migration';
