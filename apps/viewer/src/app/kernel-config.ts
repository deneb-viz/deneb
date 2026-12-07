import { ViewerSettingsModel } from './viewer-settings';
import { App } from './app';
import { I18N_TRANSLATIONS } from '../i18n';
import { FEATURES } from '../../config';
import {
    APPLICATION_NAME,
    APPLICATION_VERSION,
    DATASET_ROW_LIMIT
} from '../lib/application';
import type { VisualKernelConfig } from '@deneb-viz/powerbi-host';

/**
 * This visual's contribution to the kernel: its settings model, root
 * component, translation extension, feature flags and row limit. There is
 * no editor, so it contributes no editor slice sync and no state-install
 * hook.
 */
export const KERNEL_CONFIG: VisualKernelConfig = {
    application: { name: APPLICATION_NAME, version: APPLICATION_VERSION },
    settingsModel: ViewerSettingsModel,
    App,
    translations: I18N_TRANSLATIONS,
    featureFlags: {
        dataDrilldown: FEATURES.data_drilldown
    },
    datasetRowLimit: DATASET_ROW_LIMIT
};
