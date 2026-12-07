// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Structural canary for the dataset facts. The kernel cannot be built in a
 * node test, so its dispatch is mirrored by the update-cycle driver. This
 * locks the real kernel to the shape the mirror tests. What the store sync
 * hands to the viewer is tested by running it, in sync.test.ts.
 */
describe('dataset facts wiring', () => {
    const readSource = (...segments: string[]) =>
        readFileSync(resolve(__dirname, '..', '..', '..', ...segments), 'utf8');
    const kernelSource = readSource('app', 'visual-kernel.ts');

    it('works the flag out from the incoming data view', () => {
        expect(kernelSource).toMatch(
            /const isTruncated = isDataViewTruncated\(\s*options\?\.dataViews\?\.\[0\]\?\.metadata\s*\)/
        );
    });

    it('stores the flag in both calls that store rows', () => {
        const callsWithFlag =
            kernelSource.match(
                /setDataset\(\{\s*\.\.\.getMappedDataset\([^)]*\),\s*isTruncated\s*\}\);/g
            ) ?? [];
        expect(callsWithFlag).toHaveLength(2);
    });

    it('hands the store sync the row limit the app was built with', () => {
        expect(kernelSource).toMatch(
            /initializeStoreSynchronization\(\s*config\.syncSlices \?\? \[\],\s*config\.datasetRowLimit\s*\);/
        );
    });
});
