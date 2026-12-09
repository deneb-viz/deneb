import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState
} from 'react';
import { useThrottle } from '@uidotdev/usehooks';
import { makeStyles, mergeClasses } from '@fluentui/react-components';
import {
    OverlayScrollbarsComponent,
    type OverlayScrollbarsComponentRef
} from 'overlayscrollbars-react';
import type { EventListeners } from 'overlayscrollbars';
import 'overlayscrollbars/overlayscrollbars.css';

import { DEFAULT_VIEWPORT_SCALE } from '@deneb-viz/configuration';
import { type SpecProvider } from '@deneb-viz/vega-runtime/embed';
import {
    DEFAULT_BINDINGS_SETTINGS,
    type BindingsOrient,
    type BoundSignal,
    type SchemaValidator
} from '@deneb-viz/vega-runtime/spec-processing';
import type { Renderers } from 'vega';
import { logRender, logDebug } from '@deneb-viz/utils/logging';
import { VegaViewServices } from '@deneb-viz/vega-runtime/view';
import { VegaEmbed } from './vega-embed';
import { VegaEmbedErrorBoundary } from './vega-embed-error-boundary';
import { BindingsPane } from './bindings-pane/bindings-pane';
import { VEGA_CONTAINER_ID } from '../constants';
import {
    performIncrementalUpdate,
    resolveDataChangeAction,
    resolveDataChangeGate,
    shouldAdvancePrevValues,
    writeDatasetFacts
} from '../incremental-update';
import { computeEmbedActive } from '../embed-active';
import { useResolvedRenderMode } from '../use-resolved-render-mode';
import { isPaneAlongWidth } from '../bindings-pane-state';
import { useContainerSignalOwner } from '../use-container-signal-owner';
import { getDenebState, useDenebState } from '../../../state';
import { useDenebPlatformProvider } from '../../../components/deneb-platform';
import { INCREMENTAL_UPDATE_CONFIGURATION } from '../../../lib/vega/incremental-update-configuration';
import { DATASET_DEFAULT_NAME } from '@deneb-viz/data-core/dataset';
import {
    getScrollbarStyleVars,
    SCROLLBAR_OPTIONS
} from '../../../lib/scrollbars/scrollbar-style-vars';

/**
 * The original device pixel ratio, captured once at module load.
 * Used to compute the effective DPR when canvas DPI compensation is active.
 */
const originalDevicePixelRatio = window.devicePixelRatio;

/**
 * Module-level effective DPR, read by the devicePixelRatio getter override.
 * Updated synchronously during render by the active VisualViewer instance.
 */
let effectiveDevicePixelRatio = originalDevicePixelRatio;

/**
 * Whether the `window.devicePixelRatio` getter override has been installed.
 * The override is installed lazily on the first VisualViewer mount rather than
 * at import time, so merely importing this module never mutates global
 * `window`. Guarded by this flag so repeated mounts (multiple instances,
 * remounts) install it exactly once.
 */
let devicePixelRatioOverrideInstalled = false;

/**
 * Install the `window.devicePixelRatio` getter override, once. Idempotent: safe
 * to call from every VisualViewer mount.
 */
const installDevicePixelRatioOverride = () => {
    if (devicePixelRatioOverrideInstalled) return;
    devicePixelRatioOverrideInstalled = true;
    Object.defineProperty(window, 'devicePixelRatio', {
        get: () => effectiveDevicePixelRatio,
        configurable: true
    });
};

type ScrollPosition = { scrollTop: number; scrollLeft: number };

/**
 * Shared empty list, so that a store selector returns the same reference
 * whenever there is no compile result.
 */
const NO_BOUND_SIGNALS: BoundSignal[] = [];

const useVisualViewerStyles = makeStyles({
    container: {
        height: '100%',
        minHeight: '100%',
        width: '100%',
        minWidth: '100%',
        display: 'flex',
        // The overlayscrollbars library applies its default theme
        // (.os-theme-dark) to each .os-scrollbar element, which sets
        // --os-handle-bg, --os-handle-bg-hover, --os-handle-bg-active,
        // --os-size and --os-handle-border-radius with hard-coded theme
        // defaults. Those declarations shadow any values we set via inline
        // style on the host element, so the user's display.scrollbar*
        // settings never reach the scrollbar handle.
        //
        // Force the scrollbar elements to re-inherit each of those custom
        // properties from their cascade instead. This selector's specificity
        // (0,2,0) beats both .os-scrollbar (0,1,0) and .os-theme-dark (0,1,0),
        // so `inherit` wins. The inherited value ultimately comes from the
        // host element where getScrollbarStyleVars set the inline style vars
        // from user settings. See #480.
        '& .os-scrollbar': {
            '--os-size': 'inherit',
            '--os-handle-bg': 'inherit',
            '--os-handle-bg-hover': 'inherit',
            '--os-handle-bg-active': 'inherit',
            '--os-handle-border-radius': 'inherit'
        }
    },
    overflowVisible: { overflow: 'visible' },
    /**
     * The element that holds the scroll container and the bindings pane.
     * Without a pane it generates no box, so the scroll container is laid
     * out exactly as if this element were not there.
     */
    layoutWithoutPane: { display: 'contents' },
    layoutWithPane: {
        boxSizing: 'border-box',
        display: 'flex',
        height: '100%',
        minHeight: '100%',
        minWidth: '100%',
        position: 'relative',
        width: '100%'
    },
    // The pane is always the second child, so that changing its edge never
    // rebuilds the chart. The direction decides which edge it sits on.
    layoutPaneAtBottom: { flexDirection: 'column' },
    layoutPaneAtTop: { flexDirection: 'column-reverse' },
    layoutPaneAtRight: { flexDirection: 'row' },
    layoutPaneAtLeft: { flexDirection: 'row-reverse' },
    /**
     * Let the scroll container give up space to an inline pane: height for a
     * pane on the top or bottom, width for one on the left or right. The
     * scroll container is the element `denebContainer` is measured from, so
     * the chart is sized to the space the pane leaves.
     */
    containerGivingUpHeight: {
        flexBasis: 0,
        flexGrow: 1,
        flexShrink: 1,
        height: 'auto',
        minHeight: 0
    },
    containerGivingUpWidth: {
        flexBasis: 0,
        flexGrow: 1,
        flexShrink: 1,
        minWidth: 0,
        width: 'auto'
    }
});

type VisualViewerProps = {
    isEmbeddedInEditor?: boolean;
    /**
     * The editor's preview zoom level (percent), supplied by the editor's
     * preview area. Ignored unless `isEmbeddedInEditor`; the standalone
     * viewer always renders at the default scale.
     */
    editorZoomLevel?: number;
    /**
     * Optional schema validator for spec validation during compilation.
     * Only provided when embedded in the editor — viewer-only builds pass
     * no validator, which keeps schema dependencies out of the viewer bundle.
     */
    schemaValidator?: SchemaValidator;
};

/**
 * Master component for hosting Vega content. Handles memoisation of UI-specific dependencies to minimize re-renders.
 *
 * Uses vega-embed for rendering with compilation API (VegaEmbed component).
 *
 * When data changes from state ('known' host datasets):
 * - If spec has binding AND row count <= threshold: use `view.data()` API (preserves signals)
 * - If spec has binding AND row count > threshold: trigger full re-compile
 * - If spec has NO binding (inline or remote data): do nothing (data changes are irrelevant)
 */
export const VisualViewer = ({
    isEmbeddedInEditor,
    editorZoomLevel = 100,
    schemaValidator
}: VisualViewerProps) => {
    const {
        config,
        spec,
        logLevel,
        renderMode: chosenRenderMode,
        scaleToZoom,
        embedScale,
        previewScrollbars,
        provider,
        scrollbarColor,
        scrollbarOpacity,
        scrollbarRadius,
        scrollbarWidth,
        scrollEventThrottle,
        lastCompiled,
        values,
        isTruncated,
        mayTruncateOnExport,
        compileSpec,
        enableIncrementalDataUpdates,
        incrementalUpdateThreshold,
        viewReady,
        interfaceType,
        logDurableError,
        logDurableWarn,
        translate,
        boundSignals,
        bindingsSettings,
        patchedDenebData
    } = useDenebState((state) => ({
        spec: state.project.spec,
        config: state.project.config,
        logLevel: state.project.logLevel,
        renderMode: state.project.renderMode,
        scaleToZoom: state.project.scaleToZoom,
        embedScale:
            state.interface.embedViewport?.scale ?? DEFAULT_VIEWPORT_SCALE,
        previewScrollbars:
            state.editorPreferences.previewAreaShowScrollbarsOnOverflow,
        provider: state.project.provider as SpecProvider,
        scrollbarColor: state.visualRender.scrollbarColor,
        scrollbarOpacity: state.visualRender.scrollbarOpacity,
        scrollbarRadius: state.visualRender.scrollbarRadius,
        scrollbarWidth: state.visualRender.scrollbarWidth,
        scrollEventThrottle: state.visualRender.scrollEventThrottle,
        lastCompiled: state.compilation.lastCompiled,
        values: state.dataset.values,
        isTruncated: state.dataset.isTruncated,
        mayTruncateOnExport: state.dataset.mayTruncateOnExport,
        compileSpec: state.compilation.compile,
        enableIncrementalDataUpdates:
            state.compilation.enableIncrementalDataUpdates,
        incrementalUpdateThreshold:
            state.compilation.incrementalUpdateThreshold,
        viewReady: state.compilation.viewReady,
        interfaceType: state.interface.type,
        logDurableError: state.compilation.logDurableError,
        logDurableWarn: state.compilation.logDurableWarn,
        translate: state.i18n.translate,
        boundSignals:
            state.compilation.result?.parsed.boundSignals ?? NO_BOUND_SIGNALS,
        bindingsSettings:
            state.compilation.result?.parsed.bindingsSettings ??
            DEFAULT_BINDINGS_SETTINGS,
        patchedDenebData:
            state.compilation.result?.parsed.patchedDenebData ?? false
    }));

    // Hoisted from below the incremental-update effect so the effect's
    // dependency array can reference `onRenderingFinished` without
    // tripping the const Temporal Dead Zone at render time. Previously
    // declared near the JSX return, but the data-change effect (~line
    // 198) depends on it for the U10 incremental close — and the deps
    // array is evaluated synchronously during the component body.
    const {
        isGpuRenderingPermitted,
        onRenderingError,
        onRenderingFinished,
        onRenderingStarted,
        tooltipHandler,
        vegaLoader,
        viewEventBinders
    } = useDenebPlatformProvider();

    // The renderer the view draws with. `webgpu` falls back to `canvas` where
    // the host or the browser cannot draw with the GPU; the author's choice in
    // the project is left as it is, so the same report uses the GPU on a
    // machine that has one. `null` while the adapter check is running.
    const resolvedRenderMode = useResolvedRenderMode(
        chosenRenderMode,
        isGpuRenderingPermitted
    );
    const renderMode = resolvedRenderMode ?? chosenRenderMode;

    // Whether THIS instance is the single live embed. The retained (hidden)
    // editor instance and the standalone viewer instance can both be mounted at
    // once; exactly one runs live, chosen by the current interface mode (defect
    // C1). The inactive instance runs no compile/data/DPR side effects and
    // renders a `null` spec (see `VegaEmbed`). It also stays inactive until the
    // renderer is known, so the first draw is not made with a renderer that is
    // about to be replaced.
    const isActive =
        computeEmbedActive(interfaceType, !!isEmbeddedInEditor) &&
        resolvedRenderMode !== null;

    // Install the devicePixelRatio getter override on first mount (idempotent),
    // rather than at module import time. Installed unconditionally regardless of
    // `isActive` — the getter merely reads `effectiveDevicePixelRatio`, which
    // only the active instance writes.
    useLayoutEffect(() => {
        installDevicePixelRatioOverride();
    }, []);

    const embedScaleFactor = useMemo(() => {
        if (!scaleToZoom || renderMode === 'svg') return undefined;
        const editorScale = isEmbeddedInEditor
            ? editorZoomLevel / 100
            : DEFAULT_VIEWPORT_SCALE;
        const effectiveScale = embedScale * editorScale;
        if (Math.abs(effectiveScale - DEFAULT_VIEWPORT_SCALE) < 1e-9)
            return undefined;
        return effectiveScale;
    }, [
        scaleToZoom,
        renderMode,
        embedScale,
        isEmbeddedInEditor,
        editorZoomLevel
    ]);

    // Update the module-level DPR so Vega's canvas renderer produces enough
    // backing pixels to remain crisp after Power BI applies its CSS zoom.
    // The canvas resize() function reads devicePixelRatio() for live rendering
    // (scaleFactor in embed options only affects exports).
    // Uses useLayoutEffect to run synchronously after commit but before paint.
    useLayoutEffect(() => {
        // Only the live instance writes the shared module-level DPR, so the two
        // mounted instances never fight over `effectiveDevicePixelRatio` (defect
        // C1).
        if (!isActive) return;
        effectiveDevicePixelRatio =
            embedScaleFactor !== undefined
                ? originalDevicePixelRatio * embedScaleFactor
                : originalDevicePixelRatio;
    }, [embedScaleFactor, isActive]);

    const useScrollbars = useMemo(
        () => !isEmbeddedInEditor || previewScrollbars,
        [isEmbeddedInEditor, previewScrollbars]
    );

    // The measured scroll container for the denebContainer signal
    // owner. Captured as STATE (not a ref) so the owner hook's effects
    // re-run when the element appears — the scrollbars component
    // initializes with `defer`, so the viewport element exists only
    // after its `initialized` event.
    const [osViewportElement, setOsViewportElement] =
        useState<HTMLElement | null>(null);
    const [fallbackElement, setFallbackElement] =
        useState<HTMLDivElement | null>(null);
    const measuredContainer = useScrollbars
        ? osViewportElement
        : fallbackElement;

    // Snapshot source for compile-time container dimensions. A ref
    // (synced by effect) rather than a direct closure over
    // `measuredContainer`, so the snapshot helper stays
    // identity-stable and never retriggers the compile effects. Declared
    // here (above the data-change effect) — like `onRenderingFinished`
    // above — because effect dependency arrays are evaluated
    // synchronously during the component body, and the data-change
    // effect below needs `getCompileDimensionsSnapshot` in its deps.
    const measuredContainerRef = useRef<HTMLElement | null>(null);
    useEffect(() => {
        measuredContainerRef.current = measuredContainer;
    }, [measuredContainer]);

    /**
     * Dimensions seed for a compile, read AT CALL TIME — deliberately
     * not reactive; viewport-only changes are signal-only (see
     * docs/plans/2026-07-23-001-container-signal-consolidation-design.md).
     * Prefers the measured container when laid out; falls back to the
     * committed embedViewport (initial mount, pre-layout). The seed
     * only initializes the denebContainer signal — the owner's
     * post-embed reconcile corrects any born-stale delta.
     */
    const getCompileDimensionsSnapshot = useCallback(() => {
        const container = measuredContainerRef.current;
        if (
            container &&
            container.clientWidth > 0 &&
            container.clientHeight > 0
        ) {
            return {
                width: container.clientWidth,
                height: container.clientHeight
            };
        }
        const embedViewport = getDenebState().interface.embedViewport;
        return {
            width: embedViewport?.width ?? 0,
            height: embedViewport?.height ?? 0
        };
    }, []);

    // Track previous values reference for incremental update detection
    const prevValuesRef = useRef<unknown[] | null>(null);

    /**
     * Handle data changes from host/'known' datasets.
     */
    useEffect(() => {
        const view = VegaViewServices.getView();
        const previousValues = prevValuesRef.current;
        const gate = resolveDataChangeGate({
            prevValues: previousValues,
            values,
            isActive,
            viewReady,
            hasView: !!view
        });

        // Advance the baseline ONLY when an update is actually consumed
        // ('initialize' records the first baseline; 'act' consumes a change).
        // Critically, 'defer' (view mid-embed) does NOT advance — so when
        // `viewReady` (a dependency of this effect) flips true, the effect
        // re-runs and applies the update instead of dropping it (defect #7).
        if (shouldAdvancePrevValues(gate)) {
            prevValuesRef.current = values;
        }

        switch (gate) {
            case 'initialize':
                logDebug(
                    isActive
                        ? 'VisualViewer: Initial values set, waiting for first embed'
                        : 'VisualViewer: Initial values set (inactive instance, baseline recorded)'
                );
                return;
            case 'unchanged':
                return;
            case 'inactive':
                // Not the single live instance (defect C1): run no side effects.
                return;
            case 'defer':
                logDebug(
                    'VisualViewer: View not ready yet (runAsync in progress), skipping data change'
                );
                return;
            case 'no-view':
                logDebug('VisualViewer: No view yet, skipping data change');
                return;
        }

        // gate === 'act': an active, ready, view-bound instance is consuming a
        // data change. `view` is guaranteed non-null here (the 'no-view' gate
        // covers the null case); this guard only narrows the type.
        if (!view) return;

        // Do "recompile threshold" checks
        const effectiveThreshold = Math.min(
            incrementalUpdateThreshold,
            INCREMENTAL_UPDATE_CONFIGURATION.maxThreshold
        );

        // Distinguish "the spec has no `dataset` binding (inline/remote data)"
        // from "the dataset lookup failed" (L3). `getDataByName` swallows both
        // into `undefined`; `getDatasetPresence` separates them so a genuine
        // failure falls through to a full re-compile below instead of being
        // mistaken for inline data and silently dropping the update.
        const datasetPresence =
            VegaViewServices.getDatasetPresence(DATASET_DEFAULT_NAME);
        const dataChangeAction = resolveDataChangeAction(
            datasetPresence,
            enableIncrementalDataUpdates,
            values.length,
            effectiveThreshold
        );

        // The facts that describe `values`. A spec that defines `denebData`
        // itself keeps its own value, so there is nothing to write for it.
        const datasetFacts = patchedDenebData
            ? { isTruncated, mayTruncateOnExport, rowCount: values.length }
            : undefined;

        if (dataChangeAction === 'ignore') {
            logDebug(
                'VisualViewer: Spec uses inline data (no dataset binding) - ignoring data change'
            );
            // The view takes no new rows, but its spec can still read how
            // many the host delivered. A Vega-Lite spec in which nothing uses
            // the dataset yet, such as a new blank one, is in this position.
            if (datasetFacts) {
                writeDatasetFacts(view, datasetFacts);
            }
            return;
        }

        if (dataChangeAction === 'recompile') {
            logDebug(
                'VisualViewer: Data changed - triggering full re-compile',
                {
                    reason:
                        datasetPresence === 'error'
                            ? 'dataset lookup failed'
                            : !enableIncrementalDataUpdates
                              ? 'incremental updates disabled'
                              : 'dataset too large',
                    rowCount: values.length,
                    threshold: effectiveThreshold
                }
            );

            compileSpec({
                spec,
                config,
                provider,
                schemaValidator,
                containerDimensions: getCompileDimensionsSnapshot(),
                logLevel,
                embedOptions: {
                    renderer: renderMode as Renderers,
                    ...(embedScaleFactor !== undefined && {
                        scaleFactor: embedScaleFactor
                    })
                }
            });
            return;
        }

        logDebug(
            'VisualViewer: INCREMENTAL UPDATE - Updating data via view.data() API',
            {
                datasetName: DATASET_DEFAULT_NAME,
                rowCount: values.length,
                previousCount: previousValues?.length ?? 0
            }
        );

        performIncrementalUpdate({
            view,
            values,
            datasetFacts,
            onFailure: (reason, errorDetails) => {
                logDebug(
                    `VisualViewer: Incremental update failed (${reason}), triggering re-compile`,
                    errorDetails ? { error: errorDetails } : undefined
                );

                // Log durable error with the actual error message (shown at ERROR level in editor)
                if (errorDetails) {
                    logDurableError(errorDetails);
                }

                // Log durable warning explaining the fallback (shown at WARN level in editor)
                logDurableWarn(
                    translate('Text_Warn_Incremental_Update_Failure', [reason])
                );

                // Do NOT close the lifecycle here. The re-compile
                // below triggers VegaEmbed to re-embed, whose
                // `handleEmbed` fires `onRenderingFinished` at the
                // end of `view.runAsync()` — that is the correct
                // terminal because it fires AFTER the recompile
                // actually paints. Closing here instead would mean
                // emitting `renderingFinished(options)` to the host
                // while the recompile is still in flight; Power BI
                // export / snapshot captures sample visual state on
                // `renderingFinished`, so an early close would let
                // them capture the pre-update content. If the
                // recompile itself fails to ever paint (a real
                // orphan), the coordinator's 10s safety-net is the
                // deterministic backstop.

                // Trigger full re-compile as fallback
                compileSpec({
                    spec,
                    config,
                    provider,
                    schemaValidator,
                    containerDimensions: getCompileDimensionsSnapshot(),
                    logLevel,
                    embedOptions: {
                        renderer: renderMode as Renderers,
                        ...(embedScaleFactor !== undefined && {
                            scaleFactor: embedScaleFactor
                        })
                    }
                });
            },
            onSuccess: () => {
                logDebug(
                    'VisualViewer: INCREMENTAL UPDATE SUCCESS - Data updated via view.data() API'
                );
                // Incremental data update reconciled in place via
                // `view.data()` — no re-embed, so vega-embed.tsx's
                // `onRenderingFinished` never fires. Close the
                // lifecycle here instead so the update's
                // pending-render id terminates cleanly (R12 / AE2 /
                // U10) rather than waiting for the 10s safety-net.
                onRenderingFinished?.();
            }
        });
    }, [
        values,
        isTruncated,
        mayTruncateOnExport,
        patchedDenebData,
        viewReady,
        isActive,
        enableIncrementalDataUpdates,
        incrementalUpdateThreshold,
        spec,
        config,
        provider,
        getCompileDimensionsSnapshot,
        logLevel,
        renderMode,
        embedScaleFactor,
        compileSpec,
        schemaValidator,
        logDurableError,
        logDurableWarn,
        translate,
        onRenderingFinished
    ]);

    const osRef = useRef<OverlayScrollbarsComponentRef>(null);
    const [scrollPosition, setScrollPosition] = useState<ScrollPosition | null>(
        null
    );
    const throttledScrollPosition = useThrottle(
        scrollPosition,
        scrollEventThrottle
    );
    const classes = useVisualViewerStyles();

    // The element the chart is drawn in, from the first commit: the
    // scrollbars' host, or the plain element that stands in for it. The
    // bindings pane measures the chart against it. It cannot use the
    // measured container, which the scrollbars only create in their
    // deferred set-up, up to seconds after the chart is drawn. Once set up,
    // the scrollbars' viewport fills the host and its scrollbars overlay
    // the content, so the two are the same size.
    const [scrollHostElement, setScrollHostElement] =
        useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
        setScrollHostElement(
            useScrollbars
                ? (osRef.current?.getElement() ?? null)
                : fallbackElement
        );
    }, [useScrollbars, fallbackElement]);

    /**
     * Trigger initial compilation when spec, config, provider, or viewport changes.
     *
     * NOTE: This does NOT run on data (values) changes - those are handled by the incremental update effect above.
     * `tooltipHandler` and `vegaLoader` are NOT deps here - they are runtime options that can be updated on an
     * existing view without triggering a full re-compile/re-embed.
     */
    useEffect(() => {
        // Only the single live instance compiles (defect C1). When this instance
        // becomes active, `isActive` flips true and the effect re-fires,
        // producing the instance-appropriate scaleFactor from `embedScaleFactor`.
        if (!isActive) return;

        logDebug('VisualViewer: Triggering compilation', {
            hasSpec: !!spec,
            hasConfig: !!config,
            provider,
            dimensions: getCompileDimensionsSnapshot()
        });

        compileSpec({
            spec,
            config,
            provider,
            schemaValidator,
            containerDimensions: getCompileDimensionsSnapshot(),
            logLevel,
            embedOptions: {
                renderer: renderMode as Renderers,
                ...(embedScaleFactor !== undefined && {
                    scaleFactor: embedScaleFactor
                })
            }
        });
    }, [
        spec,
        config,
        provider,
        getCompileDimensionsSnapshot,
        logLevel,
        renderMode,
        embedScaleFactor,
        schemaValidator,
        isActive
    ]);

    /**
     * Vega visualization component using vega-embed.
     */
    const vegaComponent = useMemo(
        () => (
            <VegaEmbedErrorBoundary onError={onRenderingError}>
                <VegaEmbed
                    isActive={isActive}
                    onRenderingError={onRenderingError}
                    onRenderingFinished={onRenderingFinished}
                    onRenderingStarted={onRenderingStarted}
                    tooltipHandler={tooltipHandler}
                    vegaLoader={vegaLoader}
                    viewEventBinders={viewEventBinders}
                />
            </VegaEmbedErrorBoundary>
        ),
        [
            isActive,
            onRenderingError,
            onRenderingFinished,
            onRenderingStarted,
            tooltipHandler,
            vegaLoader,
            viewEventBinders
        ]
    );

    useEffect(() => {
        logRender('VisualViewer', {
            isEmbeddedInEditor,
            config,
            spec,
            provider,
            lastCompiled
        });
    }, [isEmbeddedInEditor, config, spec, provider, lastCompiled]);

    // Overlayscrollbars event handlers. The `initialized` callback fires after
    // the library creates its viewport element — the only safe point to read
    // `instance.elements().viewport` from (before `initialized`, osInstance()
    // is null, especially when `defer` is enabled). We route VEGA_CONTAINER_ID
    // onto the viewport element here so outside consumers (debugging, tests,
    // any CSS targeting the ID) can find the scrollable container.
    //
    // The `scroll` event is the library's native pass-through of the viewport
    // scroll event. It fires on every user scroll; our useThrottle on the
    // downstream state handles rate-limiting. Using the library's event means
    // we don't manage addEventListener/removeEventListener manually — the
    // library attaches/detaches its own listener across instance lifecycle.
    //
    // Memoized with [] deps because the only closure capture is setScrollPosition
    // (stable React state setter). This gives the `events` prop a stable
    // reference so the library does not re-wire listeners on every render.
    const scrollbarEvents = useMemo<EventListeners>(
        () => ({
            initialized: (instance) => {
                instance.elements().viewport.id = VEGA_CONTAINER_ID;
                setOsViewportElement(instance.elements().viewport);
            },
            scroll: (instance) => {
                const viewport = instance.elements().viewport;
                setScrollPosition({
                    scrollTop: viewport.scrollTop,
                    scrollLeft: viewport.scrollLeft
                });
            }
        }),
        []
    );

    useContainerSignalOwner({
        isActive,
        viewReady,
        throttledScrollPosition,
        container: measuredContainer
    });

    const scrollbarStyleVars = getScrollbarStyleVars(
        scrollbarColor,
        scrollbarOpacity,
        scrollbarRadius,
        scrollbarWidth
    );

    // Only the live instance shows a pane. The retained, hidden instance has
    // no view of its own to bind to.
    const hasBindingsPane = isActive && boundSignals.length > 0;
    const bindingsPaneKey = boundSignals
        .map((boundSignal) => boundSignal.key)
        .join('\n');
    // A floating pane overlays the chart, so the scroll container keeps its
    // full size.
    const hasInlinePane = hasBindingsPane && !bindingsSettings.float;
    const paneRunsAlongWidth = isPaneAlongWidth(bindingsSettings.orient);
    const inlineContainerClass = paneRunsAlongWidth
        ? classes.containerGivingUpHeight
        : classes.containerGivingUpWidth;
    const layoutDirectionClasses: Record<BindingsOrient, string> = {
        bottom: classes.layoutPaneAtBottom,
        top: classes.layoutPaneAtTop,
        right: classes.layoutPaneAtRight,
        left: classes.layoutPaneAtLeft
    };

    const scrollContainer = useScrollbars ? (
        <OverlayScrollbarsComponent
            ref={osRef}
            className={mergeClasses(
                classes.container,
                hasInlinePane && inlineContainerClass
            )}
            style={scrollbarStyleVars}
            options={SCROLLBAR_OPTIONS}
            events={scrollbarEvents}
            defer
        >
            {vegaComponent}
        </OverlayScrollbarsComponent>
    ) : (
        <div
            ref={setFallbackElement}
            className={mergeClasses(
                classes.container,
                classes.overflowVisible,
                hasInlinePane && inlineContainerClass
            )}
        >
            {vegaComponent}
        </div>
    );

    return (
        <div
            className={
                hasBindingsPane
                    ? mergeClasses(
                          classes.layoutWithPane,
                          layoutDirectionClasses[bindingsSettings.orient]
                      )
                    : classes.layoutWithoutPane
            }
        >
            {scrollContainer}
            {hasBindingsPane && (
                // A spec is free-form JSON, and a value in it can make a
                // control throw. The pane then disappears and the chart
                // stays up. The key retries when the bound signals are
                // redefined, so an author who fixes the spec gets the pane
                // back.
                <VegaEmbedErrorBoundary key={bindingsPaneKey}>
                    <BindingsPane
                        boundSignals={boundSignals}
                        chartSpace={scrollHostElement}
                        isActive={isActive}
                        settings={bindingsSettings}
                    />
                </VegaEmbedErrorBoundary>
            )}
        </div>
    );
};
