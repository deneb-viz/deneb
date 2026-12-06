import powerbi from 'powerbi-visuals-api';

/**
 * Numeric value of `powerbi.common.CustomVisualHostEnv.ExportReportHost`, the
 * flag the host sets while it renders a report for export (PDF, PowerPoint)
 * or a subscription. Written as a number because this package's build does
 * not inline the const enum. The `satisfies` clause fails to compile if a
 * `powerbi-visuals-api` upgrade ever gives the flag another value.
 */
const EXPORT_REPORT_HOST = 32 satisfies powerbi.common.CustomVisualHostEnv;

/**
 * Whether the host lets the visual draw with the GPU. The export service
 * renders off-screen with GPU acceleration turned off, so a visual set to
 * WebGPU draws with canvas there. `hostEnv` is a set of flags, so the export
 * flag is tested on its own rather than compared to the whole value. A host
 * that predates `hostEnv` leaves it undefined, which permits the GPU.
 */
export const isGpuRenderingPermitted = (
    hostEnv: powerbi.common.CustomVisualHostEnv | undefined
): boolean => ((hostEnv ?? 0) & EXPORT_REPORT_HOST) === 0;
