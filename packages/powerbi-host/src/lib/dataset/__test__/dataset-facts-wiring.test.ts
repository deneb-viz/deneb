// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Structural canary for the truncation flag. The kernel cannot be built in a
 * node test, so its dispatch is mirrored by the update-cycle driver. This
 * locks the real kernel and the store sync to the shape the mirror tests.
 */
describe('truncation flag wiring', () => {
    const readSource = (...segments: string[]) =>
        readFileSync(resolve(__dirname, '..', '..', '..', ...segments), 'utf8');
    const kernelSource = readSource('app', 'visual-kernel.ts');
    const syncSource = readSource('lib', 'state', 'sync.ts');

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

    it('hands the flag to the viewer in the same payload as the rows', () => {
        expect(syncSource).toMatch(
            /updateDataset\(\{\s*dataset: \{\s*fields,\s*values,\s*isTruncated\s*\}\s*\}\);/
        );
    });
});
