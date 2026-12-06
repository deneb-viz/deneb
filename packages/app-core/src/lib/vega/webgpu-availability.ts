import { renderModule } from 'vega';
import { type SpecRenderMode } from '@deneb-viz/vega-runtime/embed';

/**
 * The renderer registered under a name, if any. Vega's typings declare only
 * the two-argument form, which registers one; called with a name alone,
 * `renderModule` returns what is registered under it.
 */
const getRegisteredRenderer = renderModule as unknown as (
    name: string
) => unknown;

/**
 * How long to wait for the browser to offer a GPU adapter before treating
 * WebGPU as unavailable. A view set to `webgpu` waits for this check before
 * its first draw, so the bound stays well inside the host's rendering
 * deadline.
 */
const ADAPTER_REQUEST_TIMEOUT_MS = 3000;

type WebGpuNavigator = Navigator & {
    gpu?: { requestAdapter(): Promise<unknown> };
};

let availability: Promise<boolean> | undefined;
let knownAvailability: boolean | undefined;

/**
 * Whether this page can draw with WebGPU, once the check has finished, or
 * `undefined` while it has not run or is still running.
 */
export const getKnownWebGpuAvailability = (): boolean | undefined =>
    knownAvailability;

/**
 * Checks once per page whether a view can draw with WebGPU, and resolves with
 * the answer. Later calls get the same answer without asking again.
 *
 * The host must have registered the `webgpu` renderer by importing
 * `vega-webgpu`; Vega cannot draw with a renderer it does not know. And
 * `navigator.gpu` alone is not enough: a browser can expose the API and still
 * have no adapter, for a blocklisted GPU or a host that renders without one,
 * and the WebGPU renderer then draws nothing at all.
 */
export const checkWebGpuAvailability = (): Promise<boolean> => {
    availability ??= canDrawWithWebGpu().then((available) => {
        knownAvailability = available;
        return available;
    });
    return availability;
};

const canDrawWithWebGpu = async (): Promise<boolean> => {
    if (!getRegisteredRenderer('webgpu')) return false;
    const gpu = (navigator as WebGpuNavigator).gpu;
    if (!gpu) return false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ADAPTER_REQUEST_TIMEOUT_MS);
    });
    try {
        const adapter = await Promise.race([gpu.requestAdapter(), timeout]);
        return adapter != null;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
};

/**
 * The renderer a view draws with, given the one the author chose. `webgpu`
 * becomes `canvas` where the host does not permit the GPU or the browser has
 * no adapter, and is `null` while the adapter check is still running, so the
 * caller can hold the first draw rather than draw once with each renderer.
 */
export const resolveRenderMode = (
    chosen: SpecRenderMode,
    {
        isGpuRenderingPermitted,
        isWebGpuAvailable
    }: {
        isGpuRenderingPermitted: boolean;
        isWebGpuAvailable: boolean | undefined;
    }
): SpecRenderMode | null => {
    if (chosen !== 'webgpu') return chosen;
    if (!isGpuRenderingPermitted) return 'canvas';
    if (isWebGpuAvailable === undefined) return null;
    return isWebGpuAvailable ? 'webgpu' : 'canvas';
};
