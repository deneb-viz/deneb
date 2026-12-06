import { formattingSettings } from 'powerbi-visuals-utils-formattingmodel';
import { DEFAULTS } from './constants';

/**
 * Holds the visual's internal state, for shared code to read. Never shown
 * in the format pane, so nothing in it has a label, which would be sent for
 * translation and never displayed.
 */
export class SettingsStateManagement extends formattingSettings.CompositeCard {
    name = 'stateManagement';
    visible = false;
    viewport = new SettingsStateManagementGroupViewport(Object());
    projectMetadata = new SettingsStateManagementGroupProjectMetadata(Object());
    groups = [this.viewport, this.projectMetadata];
}

class SettingsStateManagementGroupProjectMetadata
    extends formattingSettings.Group
{
    name = 'projectMetadata';
    supportFieldConfiguration = new formattingSettings.ReadOnlyText({
        name: 'supportFieldConfiguration',
        value: DEFAULTS.stateManagement.supportFieldConfiguration
    });
    /**
     * Schema-version stamp for the persisted `stateManagement` payload.
     *
     * OWNED by the ordered migration registry in
     * `src/lib/persistence/state-management-migration.ts` — all version
     * comparison for this payload goes through that registry
     * (`isStateManagementMigrationPending` /
     * `runStateManagementLoadTimeMigrations`); never compare this value
     * directly. Empty/absent means unversioned (pre-2.0 — the last shape
     * that ever has to be sniffed); completed migrations stamp the
     * registry's `toVersion` for the entry that ran.
     */
    denebMetaVersion = new formattingSettings.ReadOnlyText({
        name: 'denebMetaVersion',
        value: DEFAULTS.stateManagement.denebMetaVersion
    });
    scaleToZoom = new formattingSettings.ToggleSwitch({
        name: 'scaleToZoom',
        value: DEFAULTS.stateManagement.scaleToZoom
    });
    consolidateFieldParameters = new formattingSettings.ToggleSwitch({
        name: 'consolidateFieldParameters',
        value: DEFAULTS.stateManagement.consolidateFieldParameters
    });
    slices = [
        this.supportFieldConfiguration,
        this.denebMetaVersion,
        this.scaleToZoom,
        this.consolidateFieldParameters
    ];
}

class SettingsStateManagementGroupViewport extends formattingSettings.Group {
    name = 'viewport';
    viewportHeight = new formattingSettings.ReadOnlyText({
        name: 'viewportHeight',
        value: DEFAULTS.stateManagement.viewportHeight
    });
    viewportWidth = new formattingSettings.ReadOnlyText({
        name: 'viewportWidth',
        value: DEFAULTS.stateManagement.viewportWidth
    });
    slices = [this.viewportHeight, this.viewportWidth];
}
