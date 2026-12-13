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

    it('sets the facts on a new view, on the spec that already has its rows, and only when Deneb owns the signal', () => {
        expect(embedSource).toMatch(/const specWithData = patchSpecWithData\(/);
        expect(embedSource).toMatch(
            /compilation\.parsed\.patchedDenebData\s*\?\s*patchSpecWithDenebData\(specWithData,/
        );
    });

    it('reads the truncation flag from the dataset the rows come from', () => {
        expect(embedSource).toMatch(/isTruncated: state\.dataset\.isTruncated/);
        expect(viewerSource).toMatch(
            /isTruncated: state\.dataset\.isTruncated/
        );
    });

    it('reads the row limit flag from the dataset the rows come from', () => {
        expect(embedSource).toMatch(
            /exceedsSafeRowLimit: state\.dataset\.exceedsSafeRowLimit/
        );
        expect(viewerSource).toMatch(
            /exceedsSafeRowLimit: state\.dataset\.exceedsSafeRowLimit/
        );
    });

    it('gives a new view every fact', () => {
        expect(embedSource).toMatch(
            /patchSpecWithDenebData\(specWithData,\s*\{\s*exceedsSafeRowLimit,\s*isTruncated,\s*rowCount: values\.length\s*\}\)/
        );
    });

    it('works the facts out for a data change only when Deneb owns the signal', () => {
        expect(viewerSource).toMatch(
            /const datasetFacts = patchedDenebData\s*\?\s*\{\s*exceedsSafeRowLimit,\s*isTruncated,\s*rowCount: values\.length\s*\}\s*:\s*undefined;/
        );
    });

    it('gives the facts to an update in place', () => {
        expect(viewerSource).toMatch(
            /performIncrementalUpdate\(\{\s*view,\s*values,\s*datasetFacts,/
        );
    });

    it('still writes the facts when a data change is ignored because the view has no dataset', () => {
        expect(viewerSource).toMatch(
            /dataChangeAction === 'ignore'[\s\S]{0,900}?writeDatasetFacts\(view, datasetFacts\)/
        );
    });

    it('counts the rows from the values the view is given', () => {
        expect(embedSource).toMatch(/rowCount: values\.length/);
        expect(viewerSource).toMatch(/rowCount: values\.length/);
    });
});
