import { visual as metadata } from '../../../pbiviz.json';
import { dataViewMappings } from '../../../capabilities.json';

export const APPLICATION_DESCRIPTION = metadata.description;

export const APPLICATION_VERSION = metadata.version;

export const APPLICATION_NAME = metadata.displayName;

/**
 * The most rows Power BI supplies to the visual in one request. Read from
 * capabilities, so it cannot drift from the window the visual asks for.
 */
export const DATASET_ROW_LIMIT =
    dataViewMappings[0].categorical.categories.dataReductionAlgorithm.window
        .count;

/** Deneb's documentation on templates: what this visual imports. */
export const TEMPLATES_DOCUMENTATION_URL = 'https://deneb.guide/docs/templates';

/** Community-maintained template collections and examples. */
export const COMMUNITY_RESOURCES_URL =
    'https://deneb.guide/community/resources';
