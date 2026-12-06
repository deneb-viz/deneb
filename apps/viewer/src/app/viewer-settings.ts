import { type formattingSettings } from 'powerbi-visuals-utils-formattingmodel';

import { PROJECT_DEFAULTS } from '@deneb-viz/configuration';
import { HostSettingsModel } from '@deneb-viz/powerbi-host';
import { ViewerTemplateCard } from './template-card';

/**
 * The visual's format pane: this app's template card first, followed by the
 * cards every edition shares (interactivity, rendered visual and data
 * limit).
 */
export class ViewerSettingsModel extends HostSettingsModel {
    viewerTemplate = new ViewerTemplateCard(
        () => this.vega.output.jsonSpec.value !== PROJECT_DEFAULTS.spec
    );
    cards: formattingSettings.Cards[] = [
        this.viewerTemplate,
        ...this.genericCards
    ];
}
