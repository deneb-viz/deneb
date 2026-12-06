import { formattingSettings } from 'powerbi-visuals-utils-formattingmodel';

import { SettingsDataLimit } from './settings-data-limit';
import { SettingsDeveloper } from './settings-developer';
import { SettingsDisplay } from './settings-display';
import { SettingsGeneral } from './settings-general';
import { SettingsInteractivity } from './settings-interactivity';
import { SettingsVega } from './settings-vega';
import { SettingsStateManagement } from './settings-state-management';

/**
 * Generic formatting-pane model shared by every composition of Deneb's
 * settings: the cards that carry no app-contributed card (e.g. the editor).
 * Kernel-side code (persistence, migration, dataset and display-mode
 * helpers) types against this class so it stays agnostic to which cards an
 * app composes on top of it.
 */
export class HostSettingsModel extends formattingSettings.Model {
    general = new SettingsGeneral();
    dataLimit = new SettingsDataLimit();
    display = new SettingsDisplay();
    vega = new SettingsVega();
    stateManagement = new SettingsStateManagement();
    developer = new SettingsDeveloper();
    /** Interactivity settings for report authors, on the `vega` object. */
    interactivity = new SettingsInteractivity(() =>
        this.vega.output.provider.value?.toString()
    );

    /**
     * The cards every edition shares, in pane order. The format pane shows
     * the first three: interactivity, rendered visual and data limit. The
     * `stateManagement`, `vega` and `developer` cards hide themselves; they
     * are listed because only a listed card is populated from the saved
     * properties, and shared code reads the template's spec, config and
     * provider and the visual's internal state from them.
     *
     * Excludes `general` (a field, not a formatting-pane card) and any
     * app-contributed card. A subclass composes its own `cards` from this
     * list (typically prepending its own card) so the shared ordering is
     * never hand-duplicated. Exposed as its own array (distinct from
     * `cards`, see below) so a subclass — or this base instance — can
     * freely reorder/mutate `cards` without that mutation reaching back
     * into this list.
     */
    genericCards: formattingSettings.Cards[] = [
        this.interactivity,
        this.display,
        this.dataLimit,
        this.stateManagement,
        this.vega,
        this.developer
    ];

    // A copy of `genericCards`, not the same array reference — so
    // in-place mutation of `cards` on a base `HostSettingsModel` instance
    // (or a subclass that reassigns `cards` from a spread, as
    // `VisualFormattingSettingsModel` does) can never alter `genericCards`.
    cards: formattingSettings.Cards[] = [...this.genericCards];
}
