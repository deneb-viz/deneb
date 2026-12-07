import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Structural canary for how the `denebData` facts reach a view. The
 * workspace has no component render tests, so the logic is tested in
 * incremental-update.test.ts and in vega-runtime, and this locks the wiring
 * of the two components.
 */
describe('dataset facts wiring', () => {
    const readSource = (fileName: string) =>
        readFileSync(resolve(__dirname, '..', 'components', fileName), 'utf8');
    const embedSource = readSource('vega-embed.tsx');
    const viewerSource = readSource('visual-viewer.tsx');

    it('sets the facts on a new view where the rows are patched in', () => {
        expect(embedSource).toMatch(/patchSpecWithData\(/);
        expect(embedSource).toMatch(/patchSpecWithDenebData\(/);
    });

    it('leaves a spec that defines denebData itself alone when embedding', () => {
        expect(embedSource).toMatch(/compilation\.parsed\.patchedDenebData/);
    });

    it('reads the truncation flag from the dataset the rows come from', () => {
        expect(embedSource).toMatch(/isTruncated: state\.dataset\.isTruncated/);
        expect(viewerSource).toMatch(
            /isTruncated: state\.dataset\.isTruncated/
        );
    });

    it('gives the facts to an update in place only when Deneb owns the signal', () => {
        expect(viewerSource).toMatch(/datasetFacts: patchedDenebData/);
    });
});
