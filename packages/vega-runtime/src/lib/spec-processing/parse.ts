import { parse as parseVega, type Spec } from 'vega';
import { compile as compileVegaLite, type TopLevelSpec } from 'vega-lite';
import { parseJsonWithResult, redactJsonFromError } from './json';
import { patchConfig } from './patch-config';
import { patchVegaSpec } from './patch-vega';
import {
    patchVegaLiteSpec,
    patchVegaLiteResponsiveSizing
} from './patch-vega-lite';
import {
    definesDenebData,
    replaceLegacySignalReferences,
    logLegacySignalWarning,
    NO_PATCHED_DIMENSIONS
} from '../signals';
import {
    DEFAULT_BINDINGS_SETTINGS,
    extractBindingsSettings,
    extractBindingsSettingsFromSpec
} from './bindings-settings';
import { getBoundSignals, type BoundSignal } from './bound-signals';
import type { ParseSpecOptions, ParsedSpec } from './types';
import { PROJECT_DEFAULTS } from '@deneb-viz/configuration';

/**
 * Parse, validate, and patch a Vega or Vega-Lite specification, which is the main entry point for spec processing.
 *
 * Process flow:
 * 1. Apply legacy signal migration (`pbiContainer` > `denebContainer`)
 * 2. Parse JSON for spec and config
 * 3. Read Deneb's settings from the `deneb` key of the config and of the
 *    spec's own config, and remove the key from both
 * 4. Patch spec with the `denebContainer` and `denebData` signals and
 *    responsive sizing
 * 5. Schema validation (if schemaValidator provided)
 * 6. Validate patched spec (Vega: parser, VL: compile)
 *
 * @param options Parsing options
 * @returns Parsed specification result
 *
 * @example
 * ```typescript
 * const result = parseSpec({
 *   spec: '{ "$schema": "...", ... }',
 *   config: '{}',
 *   provider: 'vega',
 *   schemaValidator: createSchemaValidator('vega'),
 *   containerDimensions: { width: 800, height: 600 }
 * });
 *
 * if (result.status === 'valid') {
 *   // Use result.spec
 * } else {
 *   // Handle result.errors
 * }
 * ```
 */
export const parseSpec = (options: ParseSpecOptions): ParsedSpec => {
    const {
        spec: specText,
        config: configText = PROJECT_DEFAULTS.config,
        provider,
        containerDimensions,
        schemaValidator
    } = options;

    const warnings: string[] = [];

    // Step 1: Apply legacy signal migration
    const migration = replaceLegacySignalReferences(specText);
    if (migration.hadLegacyReferences) {
        logLegacySignalWarning(migration.replacementCount);
        warnings.push(
            `Migrated ${migration.replacementCount} legacy pbiContainer signal reference(s) to denebContainer.`
        );
    }

    // Step 2: Parse JSON
    const parsedSpec = parseJsonWithResult(migration.spec);
    const parsedConfig = patchConfig(configText);

    // Check for JSON parse errors
    if (parsedSpec.errors.length > 0) {
        return {
            status: 'error',
            spec: null,
            config: null,
            errors: ['Specification JSON parse error:', ...parsedSpec.errors],
            warnings,
            patchedDimensions: NO_PATCHED_DIMENSIONS,
            boundSignals: [],
            bindingsSettings: DEFAULT_BINDINGS_SETTINGS,
            patchedDenebData: false
        };
    }

    if (parsedConfig.errors.length > 0) {
        return {
            status: 'error',
            spec: null,
            config: null,
            errors: ['Config JSON parse error:', ...parsedConfig.errors],
            warnings,
            patchedDimensions: NO_PATCHED_DIMENSIONS,
            boundSignals: [],
            bindingsSettings: DEFAULT_BINDINGS_SETTINGS,
            patchedDenebData: false
        };
    }

    // Deneb's own settings live under the `deneb` key of the config document
    // and of the spec's own config. They are read here and the key is
    // removed from both, so that neither schema validation nor Vega ever
    // sees it.
    const extracted = extractBindingsSettingsFromSpec(
        parsedSpec.result,
        parsedConfig.result ?? {}
    );
    warnings.push(...extracted.warnings);
    const config = extracted.config;

    // Step 4: Patch spec with denebContainer, denebData and responsive sizing
    const patchedSpec =
        provider === 'vega'
            ? patchVegaSpec(extracted.spec as Spec, {
                  containerDimensions
              })
            : patchVegaLiteSpec(extracted.spec as TopLevelSpec, {
                  containerDimensions
              });

    // A dimension is Deneb's when the patch added it. Once stamped it is a
    // plain number, indistinguishable from a user's own, so this comparison is
    // the only point where ownership can still be observed.
    const stamped = (key: 'width' | 'height') =>
        (parsedSpec.result as Spec)[key] == null &&
        (patchedSpec as Spec)[key] != null;
    const patchedDimensions =
        provider === 'vega'
            ? { width: stamped('width'), height: stamped('height') }
            : NO_PATCHED_DIMENSIONS;

    // The `denebData` signal is Deneb's when the patch added it: the patched
    // spec has one and the spec as written did not. Once patched, a spec has
    // an entry of that name either way, so this comparison is the only point
    // where ownership can still be observed.
    const patchedDenebData =
        definesDenebData(patchedSpec) && !definesDenebData(extracted.spec);

    // Step 5: Merge config into spec for validation
    const specWithConfig = {
        ...patchedSpec,
        config
    };

    // Step 5a: Schema validation (if validator provided)
    if (schemaValidator) {
        const schemaResult = schemaValidator(specWithConfig);
        if (!schemaResult.valid && schemaResult.warnings.length > 0) {
            warnings.push(...schemaResult.warnings);
        }
    }

    // Step 6: Validate patched spec with the appropriate compiler/parser.
    // Vega: parse with Vega parser. VL: compile with vega-lite to catch conflicts
    // introduced by patchVegaLiteSpec (e.g. duplicate param names like denebContainer).
    // The same step yields the bound signals: Vega only allows `bind` on
    // top-level signals, and Vega-Lite hoists every input binding there.
    let boundSignals: BoundSignal[] = [];
    try {
        if (provider === 'vega') {
            parseVega(specWithConfig as Spec);
            boundSignals = getBoundSignals(specWithConfig as Spec);
        } else {
            const compiled = compileVegaLite(specWithConfig as TopLevelSpec);
            boundSignals = getBoundSignals(compiled.spec);
        }
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        const redactedMessage = redactJsonFromError(message);

        return {
            status: 'error',
            spec: null,
            config,
            errors: [redactedMessage],
            warnings,
            patchedDimensions: NO_PATCHED_DIMENSIONS,
            boundSignals: [],
            bindingsSettings: extracted.settings,
            patchedDenebData: false
        };
    }

    return {
        status: 'valid',
        spec: patchedSpec,
        config,
        errors: [],
        warnings,
        patchedDimensions,
        boundSignals,
        bindingsSettings: extracted.settings,
        patchedDenebData
    };
};

/**
 * Compile a Vega-Lite spec into Vega, applying responsive sizing but excluding
 * the denebContainer signal. Intended for lazy/on-demand use (e.g. when the
 * compiled Vega pane is opened) rather than on every keystroke.
 *
 * @param spec The parsed Vega-Lite spec (pre-patch, without denebContainer)
 * @param config The parsed config object
 * @returns The compiled Vega spec, or undefined if compilation fails
 */
export const compileCleanVgSpec = (
    spec: TopLevelSpec,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    config: any
): Spec | undefined => {
    try {
        const sizedSpec = patchVegaLiteResponsiveSizing(spec);
        const sizedSpecWithConfig = {
            ...sizedSpec,
            config: extractBindingsSettings(config || {}).config
        };
        const compiled = compileVegaLite(sizedSpecWithConfig as TopLevelSpec);
        return compiled.spec;
    } catch {
        return undefined;
    }
};

/**
 * Parse a spec and return only errors/warnings for quick validation.
 * Useful for linting scenarios where you don't need the full parsed result.
 *
 * @param options Parsing options
 * @returns Object with errors and warnings arrays
 */
export const validateSpec = (
    options: ParseSpecOptions
): { errors: string[]; warnings: string[] } => {
    const result = parseSpec(options);
    return {
        errors: result.errors,
        warnings: result.warnings
    };
};
