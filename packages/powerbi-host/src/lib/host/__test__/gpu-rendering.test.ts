import { describe, expect, it } from 'vitest';
import type powerbi from 'powerbi-visuals-api';

import { isGpuRenderingPermitted } from '../gpu-rendering';

/** `CustomVisualHostEnv` values, as numbers: the const enum is not inlined here. */
const HOST_ENV = {
    Web: 1 << 0,
    Desktop: 1 << 2,
    ExportReportHost: 1 << 5,
    Mobile: 1 << 6
} as const;

const asHostEnv = (value: number) =>
    value as powerbi.common.CustomVisualHostEnv;

describe('isGpuRenderingPermitted', () => {
    it('permits the GPU in an interactive host', () => {
        expect(isGpuRenderingPermitted(asHostEnv(HOST_ENV.Web))).toBe(true);
        expect(isGpuRenderingPermitted(asHostEnv(HOST_ENV.Desktop))).toBe(
            true
        );
        expect(isGpuRenderingPermitted(asHostEnv(HOST_ENV.Mobile))).toBe(true);
    });

    it('does not permit the GPU while the host renders for export', () => {
        expect(
            isGpuRenderingPermitted(asHostEnv(HOST_ENV.ExportReportHost))
        ).toBe(false);
    });

    it('finds the export flag when other flags are set alongside it', () => {
        expect(
            isGpuRenderingPermitted(
                asHostEnv(HOST_ENV.Web | HOST_ENV.ExportReportHost)
            )
        ).toBe(false);
    });

    it('permits the GPU in a host that does not report hostEnv', () => {
        expect(isGpuRenderingPermitted(undefined)).toBe(true);
    });
});
