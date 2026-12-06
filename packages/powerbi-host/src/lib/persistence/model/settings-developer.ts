import { DEFAULTS } from './constants';
import { formattingSettings } from 'powerbi-visuals-utils-formattingmodel';

/**
 * Holds the version the saved properties were written by and the locale a
 * developer build may override. Never shown in the format pane, so nothing
 * in it has a label, which would be sent for translation and never
 * displayed.
 */
export class SettingsDeveloper extends formattingSettings.CompositeCard {
    name = 'developer';
    visible = false;
    versioning = new SettingsDeveloperGroupVersioning(Object());
    localization = new SettingsDeveloperGroupLocalization(Object());
    groups = [this.versioning, this.localization];
}

class SettingsDeveloperGroupVersioning extends formattingSettings.Group {
    name = 'versioning';
    version = new formattingSettings.ReadOnlyText({
        name: 'version',
        value: DEFAULTS.developer.version
    });
    slices = [this.version];
}

class SettingsDeveloperGroupLocalization extends formattingSettings.Group {
    name = 'localization';
    locale = new formattingSettings.AutoDropdown({
        name: 'locale',
        value: DEFAULTS.developer.locale
    });
    slices = [this.locale];
}
