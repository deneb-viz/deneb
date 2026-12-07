/* eslint-disable @typescript-eslint/no-explicit-any */
import type { TopLevelSpec } from 'vega-lite';
import { normalize } from 'vega-lite';
import { mergician } from 'mergician';
import {
    definesDenebData,
    getDenebContainerSignalFromDimensions,
    getDenebDataSignal,
    SIGNAL_DENEB_CONTAINER
} from '../signals';
import type { PatchVegaLiteOptions } from './types';

/**
 * Check if a param with the given name exists in the spec's params array.
 * Checks top-level `spec.params` only (mirroring `hasSignalNamed`
 * semantics); nested layer/unit params are out of scope.
 */
const hasParamNamed = (spec: TopLevelSpec, name: string): boolean => {
    return (
        (spec as any).params?.some((param: any) => param.name === name) ?? false
    );
};

/**
 * Check if a Vega-Lite spec uses non-standard layout (concat, hconcat, vconcat, facet).
 * Non-standard layouts don't support container-based responsive sizing.
 *
 * @param spec Vega-Lite specification
 * @returns True if spec uses non-standard layout
 */
const isNonStandardLayout = (spec: TopLevelSpec): boolean => {
    return !!(
        (spec as any).concat ||
        (spec as any).hconcat ||
        (spec as any).vconcat ||
        (spec as any).facet
    );
};

/**
 * Apply responsive container sizing to a Vega-Lite specification.
 *
 * For standard layouts (no concat/hconcat/vconcat/facet), sets `width` and/or `height`
 * to `'container'` if not already specified. Non-standard layouts are returned unchanged.
 *
 * `autosize` is deliberately left untouched: Vega-Lite infers it from container sizing
 * with `contains: 'padding'` and the correct per-dimension fit type (`fit`, `fit-x` or
 * `fit-y`), which keeps the #480 fit-including-padding behavior. Injecting a full
 * `{ type: 'fit' }` here broke specs with one explicit dimension — the explicit value
 * was reinterpreted as TOTAL chart size (axes included) instead of inner plot size,
 * shrinking the corresponding width/height signal.
 *
 * This is separated from the full patching so it can be used independently — e.g. when
 * compiling a clean Vega spec for the "Edit Vega Spec" feature, where we need container
 * sizing in the output but don't want the `denebContainer` signal injected.
 *
 * @param spec The Vega-Lite specification
 * @returns A new specification with responsive sizing applied (or the original if unchanged)
 */
export const patchVegaLiteResponsiveSizing = (
    spec: TopLevelSpec
): TopLevelSpec => {
    if (isNonStandardLayout(spec)) return spec;

    const normalized = spec as ReturnType<typeof normalize>;
    const patches: Partial<TopLevelSpec> = {};

    if (normalized.width === undefined) {
        (patches as any).width = 'container';
    }

    if (normalized.height === undefined) {
        (patches as any).height = 'container';
    }

    return Object.keys(patches).length > 0
        ? (mergician(spec, patches) as TopLevelSpec)
        : spec;
};

/**
 * Apply Deneb-specific patches to a Vega-Lite specification.
 *
 * Patches applied:
 * 1. Adds denebContainer param with container dimensions
 * 2. Adds denebData param with the facts of an empty, complete dataset
 * 3. For standard layouts: sets responsive width/height to 'container'
 *    (autosize is left for Vega-Lite to infer — see patchVegaLiteResponsiveSizing)
 * 4. For non-standard layouts: only adds the params (no container sizing)
 * 5. Merges additional params if provided
 *
 * @param spec The Vega-Lite specification to patch
 * @param options Patching options
 * @returns A new patched Vega-Lite specification
 *
 * @example
 * ```typescript
 * const patched = patchVegaLiteSpec(userSpec, {
 *   containerDimensions: { width: 800, height: 600 }
 * });
 * ```
 */
export const patchVegaLiteSpec = (
    spec: TopLevelSpec,
    options: PatchVegaLiteOptions = {}
): TopLevelSpec => {
    const { containerDimensions, additionalParams = [] } = options;

    // Apply responsive sizing first
    const sized = patchVegaLiteResponsiveSizing(spec);

    // Add denebContainer param (unless the user spec already defines one - user
    // definition wins, consistent with the Vega path) and any additional params
    const patches: Partial<TopLevelSpec> = {
        params: [
            ...(sized.params || []),
            ...(hasParamNamed(sized, SIGNAL_DENEB_CONTAINER)
                ? []
                : [
                      getDenebContainerSignalFromDimensions(
                          containerDimensions
                      ) as any
                  ]),
            // The facts start as those of an empty, complete dataset. The
            // real ones are set when a view is given its rows. A spec that
            // defines the param keeps its own.
            ...(definesDenebData(sized) ? [] : [getDenebDataSignal() as any]),
            ...additionalParams
        ]
    };

    // Merge patches with sized spec (non-mutating)
    return mergician(sized, patches) as TopLevelSpec;
};
