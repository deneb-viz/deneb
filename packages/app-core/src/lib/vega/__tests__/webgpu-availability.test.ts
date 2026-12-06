import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveRenderMode } from '../webgpu-availability';

/** Whether the host has registered the `webgpu` renderer with Vega. */
const registry = vi.hoisted(() => ({ hasWebGpuRenderer: true }));

vi.mock('vega', () => ({
    renderModule: (name: string) =>
        name === 'webgpu' && registry.hasWebGpuRenderer ? {} : undefined
}));

/** A fresh copy of the module, since the availability check is kept per page. */
const loadModule = async () => {
    vi.resetModules();
    return import('../webgpu-availability');
};

const stubGpu = (requestAdapter: () => Promise<unknown>) =>
    vi.stubGlobal('navigator', { gpu: { requestAdapter } });

afterEach(() => {
    registry.hasWebGpuRenderer = true;
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('resolveRenderMode', () => {
    const allowed = { isGpuRenderingPermitted: true };

    it('leaves svg and canvas as they are', () => {
        for (const isWebGpuAvailable of [true, false, undefined]) {
            expect(
                resolveRenderMode('svg', { ...allowed, isWebGpuAvailable })
            ).toBe('svg');
            expect(
                resolveRenderMode('canvas', { ...allowed, isWebGpuAvailable })
            ).toBe('canvas');
        }
    });

    it('draws webgpu with the GPU when the host permits it and an adapter exists', () => {
        expect(
            resolveRenderMode('webgpu', {
                ...allowed,
                isWebGpuAvailable: true
            })
        ).toBe('webgpu');
    });

    it('draws webgpu with canvas when there is no adapter', () => {
        expect(
            resolveRenderMode('webgpu', {
                ...allowed,
                isWebGpuAvailable: false
            })
        ).toBe('canvas');
    });

    it('draws webgpu with canvas when the host does not permit the GPU, whatever the adapter', () => {
        for (const isWebGpuAvailable of [true, false, undefined]) {
            expect(
                resolveRenderMode('webgpu', {
                    isGpuRenderingPermitted: false,
                    isWebGpuAvailable
                })
            ).toBe('canvas');
        }
    });

    it('has no renderer for webgpu while the adapter check is running', () => {
        expect(
            resolveRenderMode('webgpu', {
                ...allowed,
                isWebGpuAvailable: undefined
            })
        ).toBeNull();
    });
});

describe('checkWebGpuAvailability', () => {
    it('reports no WebGPU when the browser has no navigator.gpu', async () => {
        vi.stubGlobal('navigator', {});
        const { checkWebGpuAvailability, getKnownWebGpuAvailability } =
            await loadModule();
        expect(await checkWebGpuAvailability()).toBe(false);
        expect(getKnownWebGpuAvailability()).toBe(false);
    });

    it('reports no WebGPU when the host has not registered the webgpu renderer', async () => {
        registry.hasWebGpuRenderer = false;
        const requestAdapter = vi.fn(async () => ({}));
        stubGpu(requestAdapter);
        const { checkWebGpuAvailability } = await loadModule();
        expect(await checkWebGpuAvailability()).toBe(false);
        expect(requestAdapter).not.toHaveBeenCalled();
    });

    it('reports no WebGPU when the browser offers no adapter', async () => {
        stubGpu(async () => null);
        const { checkWebGpuAvailability } = await loadModule();
        expect(await checkWebGpuAvailability()).toBe(false);
    });

    it('reports no WebGPU when the adapter request fails', async () => {
        stubGpu(async () => {
            throw new Error('adapter request failed');
        });
        const { checkWebGpuAvailability } = await loadModule();
        expect(await checkWebGpuAvailability()).toBe(false);
    });

    it('reports WebGPU when the browser offers an adapter', async () => {
        stubGpu(async () => ({}));
        const { checkWebGpuAvailability, getKnownWebGpuAvailability } =
            await loadModule();
        expect(getKnownWebGpuAvailability()).toBeUndefined();
        expect(await checkWebGpuAvailability()).toBe(true);
        expect(getKnownWebGpuAvailability()).toBe(true);
    });

    it('reports no WebGPU when the adapter request never answers', async () => {
        vi.useFakeTimers();
        stubGpu(() => new Promise(() => {}));
        const { checkWebGpuAvailability } = await loadModule();
        const result = checkWebGpuAvailability();
        await vi.advanceTimersByTimeAsync(3000);
        expect(await result).toBe(false);
    });

    it('asks the browser once and gives later callers the same answer', async () => {
        const requestAdapter = vi.fn(async () => ({}));
        stubGpu(requestAdapter);
        const { checkWebGpuAvailability } = await loadModule();
        await checkWebGpuAvailability();
        await checkWebGpuAvailability();
        expect(requestAdapter).toHaveBeenCalledTimes(1);
    });
});
