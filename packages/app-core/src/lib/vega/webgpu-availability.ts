import { type SpecRenderMode } from '@deneb-viz/vega-runtime/embed';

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
 * Checks once per page whether the browser offers a GPU adapter, and resolves
 * with the answer. Later calls get the same answer without asking again.
 *
 * `navigator.gpu` alone is not enough: a browser can expose the API and still
 * have no adapter, for a blocklisted GPU or a host that renders without one,
 * and the WebGPU renderer then draws nothing at all.
 */
export const checkWebGpuAvailability = (): Promise<boolean> => {
    availability ??= requestAdapter().then((available) => {
        knownAvailability = available;
        return available;
    });
    return availability;
};

const requestAdapter = async (): Promise<boolean> => {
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
