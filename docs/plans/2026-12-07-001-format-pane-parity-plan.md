# Format Pane Parity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deneb and Deneb Runtime show the same cards in Power BI's format pane, built from one shared composition.

**Architecture:** `HostSettingsModel` in `@deneb-viz/powerbi-host` lists the cards every edition shares, and each edition puts one card of its own in front of them. The cards that hold the template and internal state hide themselves, so no edition decides what is visible.

**Tech Stack:** TypeScript 5.6, `powerbi-visuals-utils-formattingmodel`, Vitest 4.

---

## Design

### What a report author sees

| Edition       | Format pane cards, in order                                   |
| ------------- | ------------------------------------------------------------- |
| Deneb         | Editor, Interactivity, Rendered visual, Data limit            |
| Deneb Runtime | Template, Interactivity, Rendered visual, Data limit (as now) |

- **Interactivity** is new in Deneb. It has four groups: Tooltips, Context menu, Cross-filtering and Cross-highlighting.
- **Rendered visual** gains a Rendering group in Deneb, listed first: render mode and scale to report zoom.
- Deneb's settings pane in the editor is unchanged. It and the format pane change the same saved properties, so a change made in one shows in the other.
- No saved property moves. `capabilities.json` is unchanged in both editions, so existing reports and templates are unaffected.

### Decisions

- **The shared cards are on by default.** The `showAuthorSettings()` switch goes. Both editions compose `[own card, ...genericCards]`.
- **The `vega`, `stateManagement` and `developer` cards are never shown, in either edition.** Developer mode (`PBIVIZ_DEV_MODE`) no longer shows them in Deneb. Their saved values can be read from a PBIP project instead. They stay in `cards`, because only a listed card is populated from the saved properties, and shared code reads the spec, config, provider and internal state from them.
- **Each hidden card hides itself** (`visible = false` on the card class). `resolveDeveloperSettings` goes, and with it the `isDeveloperMode` field of the visual update payload, which nothing else reads.
- **One card of its own per edition.** Deneb keeps Editor and Runtime keeps Template. Neither card has a meaning in the other edition.

### Behaviour that changes in Deneb

- "Reset to default" on Rendered visual also resets render mode and scale to report zoom.
- "Reset all settings to default" also resets the interactivity settings.
- Developer mode no longer adds the Vega, State management and Developer cards.

### Not in this plan

- Each interactivity setting, render mode and scale to report zoom is held twice: on the card that shows it, and on the hidden card that shared code reads. Both copies are read from the same saved property, so they cannot disagree. Holding each once means moving about 15 readers, and is a separate change.
- The `developer` object's locale override is read only when `PBIVIZ_DEV_MODE` is on, and has no control now that its card is hidden. Removing it changes `capabilities.json` in both editions, so it is a separate decision.

### Added after the plan was written

- The hidden cards, their groups and the slices only they hold lost their labels. Nothing displays them, so the 31 strings they used were removed from `packages/powerbi-host/stringResources/en-US.json`. The interactivity slices keep theirs, because the Interactivity card shows them.

## File structure

| File                                                                         | Change                                                           |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `packages/powerbi-host/src/lib/persistence/model/host-settings-model.ts`     | Interactivity card joins `genericCards`; both switches go        |
| `packages/powerbi-host/src/lib/persistence/model/settings-display.ts`        | Rendering group is visible                                       |
| `packages/powerbi-host/src/lib/persistence/model/settings-vega.ts`           | Card hides itself                                                |
| `packages/powerbi-host/src/lib/persistence/model/settings-state-management.ts` | Card hides itself                                              |
| `packages/powerbi-host/src/lib/persistence/model/settings-developer.ts`      | Card hides itself                                                |
| `packages/powerbi-host/src/state/updates.ts`                                 | Drop `isDeveloperMode` and the `resolveDeveloperSettings` call   |
| `packages/powerbi-host/src/app/visual-kernel.ts`                             | Stop passing `isDeveloperMode`                                   |
| `apps/deneb/src/app/visual-settings.ts`                                      | Comment only; the composition line is already right              |
| `apps/viewer/src/app/viewer-settings.ts`                                     | Compose from `genericCards`; drop the override and constructor   |
| Tests beside each of the above                                               | See each task                                                    |
| `CLAUDE.md`, `docs/DEVELOPMENT.md`                                           | Describe the shared format pane                                  |

Run every test command from `/C/Repos/deneb` with an upper-case drive letter. Vitest fails every file from a lower-case one.

---

### Task 1: Shared cards by default in powerbi-host

**Files:**

- Modify: `packages/powerbi-host/src/lib/persistence/model/host-settings-model.ts`
- Modify: `packages/powerbi-host/src/lib/persistence/model/settings-display.ts`
- Modify: `packages/powerbi-host/src/lib/persistence/model/settings-vega.ts`
- Modify: `packages/powerbi-host/src/lib/persistence/model/settings-state-management.ts`
- Modify: `packages/powerbi-host/src/lib/persistence/model/settings-developer.ts`
- Modify: `packages/powerbi-host/src/state/updates.ts`
- Modify: `packages/powerbi-host/src/app/visual-kernel.ts:644`
- Test: `packages/powerbi-host/src/lib/persistence/model/__test__/host-settings-model.test.ts`
- Test: `packages/powerbi-host/src/state/__test__/updates.test.ts`
- Test: `packages/powerbi-host/src/state/__test__/updates-oof-viewport-replay.test.ts`

- [ ] **Step 1: Write the failing tests**

In `host-settings-model.test.ts`, replace the `describe('HostSettingsModel (base, no editor card)', …)` block's first test with these three, and leave the other two tests in the block as they are:

```ts
    it('lists the cards every edition shares, in pane order', () => {
        const model = new HostSettingsModel();
        expect(model.cards.map((card) => card.constructor.name)).toEqual([
            'SettingsInteractivity',
            'SettingsDisplay',
            'SettingsDataLimit',
            'SettingsStateManagement',
            'SettingsVega',
            'SettingsDeveloper'
        ]);
    });

    it('shows the interactivity, rendered visual and data limit cards, with the rendering group', () => {
        const model = new HostSettingsModel();
        expect(model.interactivity.visible).not.toBe(false);
        expect(model.display.visible).not.toBe(false);
        expect(model.dataLimit.visible).not.toBe(false);
        expect(model.display.rendering.visible).not.toBe(false);
    });

    it('never shows the cards that hold the template and internal state', () => {
        const model = new HostSettingsModel();
        expect(model.vega.visible).toBe(false);
        expect(model.stateManagement.visible).toBe(false);
        expect(model.developer.visible).toBe(false);
    });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd /C/Repos/deneb/packages/powerbi-host && npx vitest run src/lib/persistence/model/__test__/host-settings-model.test.ts`
Expected: FAIL. The card order has no `SettingsInteractivity`, and `vega.visible` is `undefined`.

- [ ] **Step 3: Implement**

`host-settings-model.ts`, the whole class:

```ts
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
```

`settings-display.ts`: replace the rendering group's doc comment and delete its `visible = false;` line:

```ts
/**
 * Render mode and scale to report zoom, grouped as Deneb's settings pane
 * groups them. Both are stored on other objects than this card's.
 */
class SettingsDisplayGroupRendering extends formattingSettings.Group {
    name = 'rendering';
    displayNameKey = 'Objects_Display_Group_Rendering';
    renderMode = new VegaAutoDropdown({
```

`settings-vega.ts`:

```ts
/**
 * Holds the template (spec, config and provider) and every other setting
 * saved on the `vega` object, for shared code to read. Never shown: the
 * format pane shows the settings an author may change on the interactivity
 * and rendered visual cards.
 */
export class SettingsVega extends formattingSettings.CompositeCard {
    name = 'vega';
    displayNameKey = 'Objects_Vega';
    visible = false;
```

`settings-state-management.ts`:

```ts
/**
 * Holds the visual's internal state, for shared code to read. Never shown
 * in the format pane.
 */
export class SettingsStateManagement extends formattingSettings.CompositeCard {
    name = 'stateManagement';
    displayNameKey = 'Objects_StateManagement';
    descriptionKey = 'Objects_StateManagement_Description';
    visible = false;
```

`settings-developer.ts`:

```ts
/**
 * Holds the version the saved properties were written by and the locale a
 * developer build may override. Never shown in the format pane.
 */
export class SettingsDeveloper extends formattingSettings.CompositeCard {
    name = 'developer';
    displayNameKey = 'Objects_Developer';
    descriptionKey = 'Objects_Developer_Description';
    visible = false;
```

`updates.ts`: the payload type and the start of `setVisualUpdateOptions`:

```ts
export type VisualUpdateDataPayload = {
    options: powerbi.extensibility.visual.VisualUpdateOptions;
};
```

```ts
        setVisualUpdateOptions: (payload) => {
            const { options } = payload;
            const settings = getVisualFormattingModel(options?.dataViews?.[0]);
            // Apply consistent updates we will always need
```

`visual-kernel.ts:644`:

```ts
        setVisualUpdateOptions({ options });
```

In `updates.test.ts` and `updates-oof-viewport-replay.test.ts`, delete each `isDeveloperMode: false` line and each `resolveDeveloperSettings: vi.fn(),` line.

- [ ] **Step 4: Run the package's tests and type check**

Run: `cd /C/Repos/deneb/packages/powerbi-host && npx vitest run && npx tsc --noEmit -p tsconfig.json`
Expected: every test passes; no type errors.

### Task 2: Deneb composes the shared cards

**Files:**

- Modify: `apps/deneb/src/app/visual-settings.ts`
- Test: `apps/deneb/src/app/__test__/visual-settings.test.ts`

- [ ] **Step 1: Build the host package, which the app tests read from `dist`**

Run: `cd /C/Repos/deneb && npm run build -w @deneb-viz/powerbi-host`
Expected: exits 0.

- [ ] **Step 2: Write the tests**

In `visual-settings.test.ts`, add `FormattingSettingsService` to the imports:

```ts
import { FormattingSettingsService } from 'powerbi-visuals-utils-formattingmodel';
```

Replace the whole `describe('VisualFormattingSettingsModel (composed by the visual)', …)` block with:

```ts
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

describe('VisualFormattingSettingsModel format pane', () => {
    it('shows exactly the editor, interactivity, rendered visual and data limit cards', () => {
        expect(
            built(VisualFormattingSettingsModel).cards.map((card) => card.uid)
        ).toEqual(['editor-card', 'vega-card', 'display-card', 'dataLimit-card']);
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
```

- [ ] **Step 3: Run the tests**

Run: `cd /C/Repos/deneb/apps/deneb && npx vitest run src/app/__test__/visual-settings.test.ts`
Expected: PASS. Deneb's composition line needs no change; the tests pin what Task 1 gave it.

- [ ] **Step 4: Update the model's comment**

`visual-settings.ts`:

```ts
/**
 * The visual's composed formatting-pane model: this app's editor card
 * first, followed by the cards every edition shares (interactivity,
 * rendered visual and data limit).
 *
 * The settings pane in the editor changes the same saved properties as the
 * interactivity card and the rendered visual card's rendering group, so a
 * change made in either place shows in the other.
 */
export class VisualFormattingSettingsModel extends HostSettingsModel {
    editor = new SettingsEditor();
    cards = [this.editor, ...this.genericCards];
}
```

### Task 3: Deneb Runtime composes the shared cards

**Files:**

- Modify: `apps/viewer/src/app/viewer-settings.ts`
- Test: `apps/viewer/src/app/__test__/viewer-settings.test.ts`

- [ ] **Step 1: Write the tests**

In `viewer-settings.test.ts`, add the host model to the imports:

```ts
import { HostSettingsModel } from '@deneb-viz/powerbi-host';
```

Replace the test `'keeps the host cards hidden, in developer mode too'` with:

```ts
    it('never shows the cards that hold the template and internal state', () => {
        const model = populated();
        expect(model.vega.visible).toBe(false);
        expect(model.stateManagement.visible).toBe(false);
        expect(model.developer.visible).toBe(false);
    });

    it('shows the cards every edition shares, unchanged, after its own Template card', () => {
        const shared = service.buildFormattingModel(
            service.populateFormattingSettingsModel(HostSettingsModel, {
                metadata: { columns: [], objects: {} }
            } as powerbi.DataView)
        );
        expect(build(populated()).cards.slice(1)).toEqual(shared.cards);
    });
```

- [ ] **Step 2: Run the tests to verify the old composition fails to compile or run**

Run: `cd /C/Repos/deneb/apps/viewer && npx vitest run src/app/__test__/viewer-settings.test.ts`
Expected: FAIL. `showAuthorSettings` no longer exists on the host model.

- [ ] **Step 3: Implement**

`viewer-settings.ts`, the whole file:

```ts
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
```

- [ ] **Step 4: Run the app's tests**

Run: `cd /C/Repos/deneb/apps/viewer && npx vitest run`
Expected: every test passes.

### Task 4: Documentation, full check and commit

**Files:**

- Modify: `CLAUDE.md`
- Modify: `docs/DEVELOPMENT.md`

- [ ] **Step 1: Describe the format pane in `CLAUDE.md`**

Add a `### Format Pane` section after `### Support Field Configuration`:

```markdown
### Format Pane

Both editions show the same cards in Power BI's format pane, after one card of their own: Deneb's editor card, and Deneb Runtime's template card.

- **Composition:** `HostSettingsModel` (`@deneb-viz/powerbi-host`) lists the shared cards in `genericCards`. Each edition's model sets `cards` to its own card followed by `...genericCards`, and nothing else. A test in each app checks that everything after its own card equals what the host model builds.
- **Shown:** Interactivity, Rendered visual and Data limit. The settings pane in Deneb's editor changes the same saved properties as the Interactivity card and the Rendered visual card's Rendering group.
- **Never shown:** the `vega`, `stateManagement` and `developer` cards hide themselves. They stay listed because only a listed card is populated from the saved properties, and shared code reads the spec, config, provider and internal state from them. Read their saved values from a PBIP project.
- **A setting stored on another object:** a card can show a setting that is stored on a different capabilities object, through `onObject` (`slice-on-object.ts`). The property stays where capabilities declare it.
- **Reset:** a card's "Reset to default" reverts every slice in its visible groups, hidden slices included. Keep the spec and internal state off any card an author can reset.
```

- [ ] **Step 2: Correct the developer mode note in `docs/DEVELOPMENT.md`**

Under the `PBIVIZ_DEV_MODE` bullet in the environment variable list, add:

```markdown
    - Does not add cards to the format pane. The `vega`, `stateManagement` and `developer` objects are never shown there; read their saved values from a PBIP project.
```

- [ ] **Step 3: Run the full local check**

Run: `cd /C/Repos/deneb && npm run ci:local`
Expected: exits 0.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: show interactivity and rendering settings in Deneb's format pane"
```

## Checks in Power BI Desktop

These need the format pane itself, so they are done by hand on a packaged build of each edition.

1. Deneb shows Editor, Interactivity, Rendered visual and Data limit, in that order. Runtime shows Template first and the same three after it.
2. In Deneb, with the editor open, change render mode in the format pane. The settings pane shows the new value, and the reverse.
3. In Deneb, "Reset to default" on Interactivity leaves the spec and config in place.
4. A report saved before this change opens with its interactivity and rendering settings as they were.
