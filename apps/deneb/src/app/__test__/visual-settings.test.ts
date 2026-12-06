import type powerbi from 'powerbi-visuals-api';
import { describe, expect, it } from 'vitest';
import { FormattingSettingsService } from 'powerbi-visuals-utils-formattingmodel';

import {
    HostSettingsModel,
    VisualFormattingSettingsService,
    getVisualFormattingModel
} from '@deneb-viz/powerbi-host';
import {
    VisualFormattingSettingsModel,
    getVisualSettings
} from '../visual-settings';

/**
 * Minimal fake sufficient for `FormattingSettingsService`: it only calls
 * `getDisplayName` on the bound localization manager, and only for slices
 * that declare a `*Key` property.
 */
const fakeLocalizationManager = {
    getDisplayName: (key: string) => key
} as unknown as powerbi.extensibility.ILocalizationManager;

const service = new FormattingSettingsService(fakeLocalizationManager);

/** The format pane a model class builds for a visual with no saved properties. */
const built = (modelClass: new () => HostSettingsModel) =>
    service.buildFormattingModel(
        service.populateFormattingSettingsModel(modelClass, {
            metadata: { columns: [], objects: {} }
        } as unknown as powerbi.DataView)
    );

/** Every slice uid in a built formatting model, as `object-property`. */
const sliceUids = (model: powerbi.visuals.FormattingModel): string[] =>
    model.cards.flatMap((card) =>
        card.groups.flatMap((group) =>
            ('slices' in group ? (group.slices ?? []) : []).map(
                (slice) => slice.uid
            )
        )
    );

/**
 * The visual's format pane: the editor card leads, followed by the cards
 * every edition shares.
 */
describe('VisualFormattingSettingsModel format pane', () => {
    it('shows exactly the editor, interactivity, rendered visual and data limit cards', () => {
        expect(
            built(VisualFormattingSettingsModel).cards.map((card) => card.uid)
        ).toEqual([
            'editor-card',
            'vega-card',
            'display-card',
            'dataLimit-card'
        ]);
    });

    it('shows the cards every edition shares, unchanged, after its own editor card', () => {
        expect(built(VisualFormattingSettingsModel).cards.slice(1)).toEqual(
            built(HostSettingsModel).cards
        );
    });

    it('leads the rendered visual card with render mode and scale to zoom', () => {
        const displayCard = built(VisualFormattingSettingsModel).cards.find(
            (card) => card.uid === 'display-card'
        );
        const [rendering] = displayCard?.groups ?? [];
        expect(rendering?.uid).toBe('rendering-group');
        expect(
            (rendering && 'slices' in rendering
                ? (rendering.slices ?? [])
                : []
            ).map((slice) => slice.uid)
        ).toEqual(['vega-renderMode', 'stateManagement-scaleToZoom']);
    });

    it('never exposes the spec, config or internal state', () => {
        const exposed = sliceUids(built(VisualFormattingSettingsModel));
        expect(exposed.length).toBeGreaterThan(0);
        for (const uid of [
            'vega-jsonSpec',
            'vega-jsonConfig',
            'vega-provider',
            'vega-logLevel',
            'stateManagement-viewportHeight',
            'stateManagement-supportFieldConfiguration',
            'developer-locale'
        ]) {
            expect(exposed).not.toContain(uid);
        }
    });
});

describe('getVisualFormattingModel after binding VisualFormattingSettingsModel', () => {
    it('returns an instance whose first card is the editor card, matching what the kernel re-seeds the store with', () => {
        VisualFormattingSettingsService.bind(
            fakeLocalizationManager,
            VisualFormattingSettingsModel
        );

        const model = getVisualFormattingModel();

        expect(model.cards[0].name).toBe('editor');
    });
});

describe('getVisualSettings', () => {
    it('throws when the bound model lacks the editor card (a bare HostSettingsModel)', () => {
        const bareSettings = new HostSettingsModel();

        expect(() => getVisualSettings(bareSettings)).toThrow();
    });

    it('returns the settings unchanged when the editor card is present', () => {
        const settings = new VisualFormattingSettingsModel();

        expect(getVisualSettings(settings)).toBe(settings);
    });
});
