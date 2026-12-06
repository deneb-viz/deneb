import { useEffect, useState } from 'react';
import { type SpecRenderMode } from '@deneb-viz/vega-runtime/embed';

import {
    checkWebGpuAvailability,
    getKnownWebGpuAvailability,
    resolveRenderMode
} from '../../lib/vega/webgpu-availability';

/**
 * The renderer the view draws with, or `null` while it waits for the WebGPU
 * adapter check. The check runs only once a view is set to `webgpu`, so a
 * page that never uses it never asks the browser for a GPU.
 */
export const useResolvedRenderMode = (
    chosen: SpecRenderMode,
    isGpuRenderingPermitted: boolean
): SpecRenderMode | null => {
    const [isWebGpuAvailable, setIsWebGpuAvailable] = useState(
        getKnownWebGpuAvailability
    );
    const needsCheck =
        chosen === 'webgpu' &&
        isGpuRenderingPermitted &&
        isWebGpuAvailable === undefined;

    useEffect(() => {
        if (!needsCheck) return;
        let isCurrent = true;
        void checkWebGpuAvailability().then((available) => {
            if (isCurrent) setIsWebGpuAvailable(available);
        });
        return () => {
            isCurrent = false;
        };
    }, [needsCheck]);

    return resolveRenderMode(chosen, {
        isGpuRenderingPermitted,
        isWebGpuAvailable
    });
};
