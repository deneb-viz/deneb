import { describe, expect, it, vi } from 'vitest';
import type { TopLevelSpec } from 'vega-lite';

// Spy on the legacy-signal deprecation warning without disabling the real
// migration. The warning is gated + latched (covered by the signals migration
// suite); here we only assert that parseSpec invokes it.
vi.mock('../../signals', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../signals')>();
    return { ...actual, logLegacySignalWarning: vi.fn() };
});

import { parseSpec, validateSpec, compileCleanVgSpec } from '../parse';
import { SIGNAL_DENEB_CONTAINER, logLegacySignalWarning } from '../../signals';

describe('parseSpec', () => {
    it('should parse valid Vega spec', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "width": 400,
            "height": 200,
            "marks": []
        }`;

        const result = parseSpec({
            spec,
            provider: 'vega'
        });

        expect(result.status).toBe('valid');
        expect(result.spec).toBeDefined();
        expect(result.errors).toHaveLength(0);
    });

    it('should parse valid Vega-Lite spec', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
            "data": {"name": "table"},
            "mark": "bar",
            "encoding": {
                "x": {"field": "a", "type": "ordinal"},
                "y": {"field": "b", "type": "quantitative"}
            }
        }`;

        const result = parseSpec({
            spec,
            provider: 'vegaLite'
        });

        expect(result.status).toBe('valid');
        expect(result.spec).toBeDefined();
        expect(result.errors).toHaveLength(0);
    });

    it('should apply signal migration automatically', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "width": {"signal": "pbiContainer.width"},
            "height": {"signal": "pbiContainer.height"},
            "marks": []
        }`;

        const result = parseSpec({
            spec,
            provider: 'vega'
        });

        expect(result.status).toBe('valid');
        const specObj = result.spec as any;
        expect(JSON.stringify(specObj)).toContain('denebContainer');
        expect(JSON.stringify(specObj)).not.toContain('pbiContainer');
    });

    it('should add denebContainer signal to Vega spec', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": []
        }`;

        const result = parseSpec({
            spec,
            provider: 'vega'
        });

        expect(result.status).toBe('valid');
        const specObj = result.spec as any;
        expect(specObj.signals).toBeDefined();
        const denebSignal = specObj.signals.find(
            (s: any) => s.name === SIGNAL_DENEB_CONTAINER
        );
        expect(denebSignal).toBeDefined();
    });

    it('should add denebContainer param to Vega-Lite spec', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
            "data": {"name": "table"},
            "mark": "bar",
            "encoding": {}
        }`;

        const result = parseSpec({
            spec,
            provider: 'vegaLite'
        });

        expect(result.status).toBe('valid');
        const specObj = result.spec as any;
        expect(specObj.params).toBeDefined();
        const denebParam = specObj.params.find(
            (p: any) => p.name === SIGNAL_DENEB_CONTAINER
        );
        expect(denebParam).toBeDefined();
    });

    it('should apply responsive sizing when containerDimensions provided', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": []
        }`;

        const result = parseSpec({
            spec,
            provider: 'vega',
            containerDimensions: { width: 800, height: 600 }
        });

        expect(result.status).toBe('valid');
        const specObj = result.spec as any;
        expect(specObj.width).toBe(800);
        expect(specObj.height).toBe(600);
    });

    it('should merge config with spec', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": []
        }`;
        const config = '{"mark": {"color": "steelblue"}}';

        const result = parseSpec({
            spec,
            config,
            provider: 'vega'
        });

        expect(result.status).toBe('valid');
        expect(result.config).toBeDefined();
        expect(result.config.mark).toEqual({ color: 'steelblue' });
    });

    it('should return error for invalid JSON in spec', () => {
        const invalidSpec = '{"marks": invalid}';

        const result = parseSpec({
            spec: invalidSpec,
            provider: 'vega'
        });

        expect(result.status).toBe('error');
        expect(result.spec).toBeNull();
        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.errors[0]).toContain('Specification JSON parse error');
    });

    it('should return error for invalid JSON in config', () => {
        const spec =
            '{"$schema": "https://vega.github.io/schema/vega/v5.json", "marks": []}';
        const invalidConfig = '{"mark": invalid}';

        const result = parseSpec({
            spec,
            config: invalidConfig,
            provider: 'vega'
        });

        expect(result.status).toBe('error');
        expect(result.spec).toBeNull();
        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.errors[0]).toContain('Config JSON parse error');
    });

    it('should pass through valid specs even with referenced scales', () => {
        // Vega is lenient during parsing - scale validation happens at runtime
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": [{
                "type": "rect",
                "encode": {
                    "update": {
                        "x": {"scale": "nonexistent", "field": "a"}
                    }
                }
            }]
        }`;

        const result = parseSpec({
            spec,
            provider: 'vega'
        });

        // Vega parser accepts this - runtime validation is separate
        expect(result.status).toBe('valid');
        expect(result.spec).toBeDefined();
    });

    it('should return error for invalid Vega-Lite spec structure', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
            "mark": {"type": "bar"},
            "encoding": {"x": {"field": "a", "type": "invalid_type"}}
        }`;

        const result = parseSpec({
            spec,
            provider: 'vegaLite'
        });

        expect(result.status).toBe('error');
        expect(result.spec).toBeNull();
        expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should handle actual errors with reasonable message length', () => {
        // Test with actually invalid JSON to trigger a real error
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": [invalid json here]
        }`;

        const result = parseSpec({
            spec,
            provider: 'vega'
        });

        // Should have an error from JSON parsing
        expect(result.errors.length).toBeGreaterThan(0);
        // Error messages should be reasonable length
        result.errors.forEach((error) => {
            expect(typeof error).toBe('string');
            expect(error.length).toBeGreaterThan(0);
        });
    });

    it('should handle empty spec string as empty object', () => {
        // stripComments converts empty string to '{}' which Vega will validate
        const result = parseSpec({
            spec: '',
            provider: 'vega'
        });

        // Empty object is valid Vega (though not useful)
        expect(result.status).toBe('valid');
        expect(result.spec).toBeDefined();
    });

    it('should handle whitespace-only spec', () => {
        const result = parseSpec({
            spec: '   \n   ',
            provider: 'vega'
        });

        expect(result.status).toBe('error');
        expect(result.spec).toBeNull();
        expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should default config to empty object if not provided', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": []
        }`;

        const result = parseSpec({
            spec,
            provider: 'vega'
        });

        expect(result.status).toBe('valid');
        expect(result.config).toBeDefined();
        expect(result.config.background).toBe('transparent');
    });

    it('should handle real-world bar chart spec', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "description": "A basic bar chart",
            "data": [
                {
                    "name": "table",
                    "values": [
                        {"category": "A", "amount": 28},
                        {"category": "B", "amount": 55}
                    ]
                }
            ],
            "scales": [
                {
                    "name": "xscale",
                    "type": "band",
                    "domain": {"data": "table", "field": "category"},
                    "range": "width",
                    "padding": 0.05
                },
                {
                    "name": "yscale",
                    "domain": {"data": "table", "field": "amount"},
                    "nice": true,
                    "range": "height"
                }
            ],
            "axes": [
                {"orient": "bottom", "scale": "xscale"},
                {"orient": "left", "scale": "yscale"}
            ],
            "marks": [
                {
                    "type": "rect",
                    "from": {"data": "table"},
                    "encode": {
                        "enter": {
                            "x": {"scale": "xscale", "field": "category"},
                            "width": {"scale": "xscale", "band": 1},
                            "y": {"scale": "yscale", "field": "amount"},
                            "y2": {"scale": "yscale", "value": 0}
                        },
                        "update": {
                            "fill": {"value": "steelblue"}
                        }
                    }
                }
            ]
        }`;

        const result = parseSpec({
            spec,
            provider: 'vega',
            containerDimensions: { width: 800, height: 600 }
        });

        expect(result.status).toBe('valid');
        expect(result.spec).toBeDefined();
        expect(result.errors).toHaveLength(0);
    });

    it('invokes the legacy-signal deprecation warning when migrating pbiContainer references', () => {
        // Spec with a legacy pbiContainer reference (in the description).
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "width": 400,
            "height": 200,
            "signals": [{"name": "customSignal", "value": 1}],
            "marks": []
        }`;
        const specWithLegacy = spec.replace(
            '"width"',
            '"description": "Uses pbiContainer signal", "width"'
        );

        // Isolate this parse's call from any earlier legacy-spec test (the spy
        // is module-scoped for the file).
        vi.mocked(logLegacySignalWarning).mockClear();

        parseSpec({
            spec: specWithLegacy,
            provider: 'vega'
        });

        expect(logLegacySignalWarning).toHaveBeenCalledTimes(1);
        expect(
            vi.mocked(logLegacySignalWarning).mock.calls[0][0]
        ).toBeGreaterThan(0);
    });

    it('should validate post-patch Vega-Lite spec via compilation', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
            "data": {"name": "table"},
            "mark": "bar",
            "encoding": {
                "x": {"field": "a", "type": "ordinal"},
                "y": {"field": "b", "type": "quantitative"}
            }
        }`;

        const result = parseSpec({
            spec,
            provider: 'vegaLite',
            containerDimensions: { width: 800, height: 600 }
        });

        expect(result.status).toBe('valid');

        // The patched spec SHOULD contain denebContainer
        const specObj = result.spec as any;
        const denebParam = specObj.params.find(
            (p: any) => p.name === SIGNAL_DENEB_CONTAINER
        );
        expect(denebParam).toBeDefined();
    });

    it('should return error for Vega spec that fails parser validation', () => {
        // A spec with duplicate signal names that Vega parser rejects
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "signals": [
                {"name": "mySignal", "value": 1},
                {"name": "mySignal", "value": 2}
            ],
            "marks": []
        }`;

        const result = parseSpec({
            spec,
            provider: 'vega'
        });

        expect(result.status).toBe('error');
        expect(result.spec).toBeNull();
        expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should invoke schemaValidator when provided', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": []
        }`;
        const mockValidator = vi.fn().mockReturnValue({
            valid: false,
            warnings: ['Test schema warning']
        });

        const result = parseSpec({
            spec,
            provider: 'vega',
            schemaValidator: mockValidator
        });

        expect(result.status).toBe('valid');
        expect(mockValidator).toHaveBeenCalled();
        expect(result.warnings).toContain('Test schema warning');
    });

    it('should parse JSONC spec with comments', () => {
        const spec = `{
            // Vega spec with comments
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            /* Container dimensions */
            "width": 400,
            "height": 200, // Fixed height
            "marks": [] // Empty marks array
        }`;

        const result = parseSpec({
            spec,
            provider: 'vega'
        });

        expect(result.status).toBe('valid');
        expect(result.spec).toBeDefined();
        const specObj = result.spec as any;
        expect(specObj.width).toBe(400);
        expect(specObj.height).toBe(200);
    });

    it('should parse JSONC config with comments', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": []
        }`;
        const config = `{
            // Color configuration
            "mark": {
                "color": "steelblue" /* Default color */
            }
        }`;

        const result = parseSpec({
            spec,
            config,
            provider: 'vega'
        });

        expect(result.status).toBe('valid');
        expect(result.config).toBeDefined();
        expect(result.config.mark.color).toBe('steelblue');
    });
});

describe('parseSpec patchedDimensions', () => {
    const containerDimensions = { width: 800, height: 600 };

    it('marks both dimensions as owned when Deneb stamps them into a Vega spec', () => {
        const result = parseSpec({
            spec: '{"marks": []}',
            provider: 'vega',
            containerDimensions
        });

        expect(result.status).toBe('valid');
        expect(result.patchedDimensions).toEqual({ width: true, height: true });
    });

    it('marks only the dimension Deneb stamped when the spec supplies the other', () => {
        const result = parseSpec({
            spec: '{"width": 400, "marks": []}',
            provider: 'vega',
            containerDimensions
        });

        expect(result.patchedDimensions).toEqual({
            width: false,
            height: true
        });
    });

    it('treats a user-supplied zero dimension as the user’s, not Deneb’s', () => {
        const result = parseSpec({
            spec: '{"width": 0, "height": 0, "marks": []}',
            provider: 'vega',
            containerDimensions
        });

        expect(result.patchedDimensions).toEqual({
            width: false,
            height: false
        });
    });

    it('marks neither dimension as owned when the spec defines width and height signals', () => {
        const result = parseSpec({
            spec: `{
                "signals": [
                    { "name": "width", "value": 300 },
                    { "name": "height", "value": 200 }
                ],
                "marks": []
            }`,
            provider: 'vega',
            containerDimensions
        });

        expect(result.status).toBe('valid');
        expect(result.patchedDimensions).toEqual({
            width: false,
            height: false
        });
    });

    it('marks neither dimension as owned when no container dimensions are provided', () => {
        const result = parseSpec({
            spec: '{"marks": []}',
            provider: 'vega'
        });

        expect(result.patchedDimensions).toEqual({
            width: false,
            height: false
        });
    });

    it('marks neither dimension as owned for a Vega-Lite spec', () => {
        const result = parseSpec({
            spec: '{"mark": "bar", "data": {"values": []}}',
            provider: 'vegaLite',
            containerDimensions
        });

        expect(result.status).toBe('valid');
        expect(result.patchedDimensions).toEqual({
            width: false,
            height: false
        });
    });

    it('marks neither dimension as owned when the spec fails to parse', () => {
        const result = parseSpec({
            spec: '{"marks": [',
            provider: 'vega',
            containerDimensions
        });

        expect(result.status).toBe('error');
        expect(result.patchedDimensions).toEqual({
            width: false,
            height: false
        });
    });
});

describe('validateSpec', () => {
    it('should return errors for invalid spec', () => {
        const invalidSpec = '{"marks": invalid}';

        const result = validateSpec({
            spec: invalidSpec,
            provider: 'vega'
        });

        expect(result.errors.length).toBeGreaterThan(0);
        expect(result.warnings).toHaveLength(0);
    });

    it('should return empty errors for valid spec', () => {
        const validSpec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": []
        }`;

        const result = validateSpec({
            spec: validSpec,
            provider: 'vega'
        });

        expect(result.errors).toHaveLength(0);
    });

    it('should have similar performance to parseSpec', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": []
        }`;

        // validateSpec calls parseSpec internally, so they should both work
        const validateResult = validateSpec({ spec, provider: 'vega' });
        const parseResult = parseSpec({ spec, provider: 'vega' });

        // Both should return the same validation result
        expect(validateResult.errors).toEqual(parseResult.errors);
        expect(validateResult.warnings).toEqual(parseResult.warnings);
    });
});

describe('parseSpec Integration', () => {
    it('should handle complete workflow: migration + patching + validation', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "width": {"signal": "pbiContainer.width"},
            "height": 200,
            "data": [{"name": "table", "values": []}],
            "marks": []
        }`;

        const config = '{"mark": {"tooltip": true}}';

        const result = parseSpec({
            spec,
            config,
            provider: 'vega',
            containerDimensions: { width: 1024, height: 768 }
        });

        expect(result.status).toBe('valid');
        expect(result.spec).toBeDefined();
        expect(result.config).toBeDefined();
        expect(result.errors).toHaveLength(0);

        const specObj = result.spec as any;

        // Check migration
        expect(JSON.stringify(specObj)).toContain('denebContainer');
        expect(JSON.stringify(specObj)).not.toContain('pbiContainer');

        // Check patching
        expect(specObj.signals).toBeDefined();
        expect(
            specObj.signals.find((s: any) => s.name === SIGNAL_DENEB_CONTAINER)
        ).toBeDefined();

        // Check responsive sizing
        expect(specObj.width).toHaveProperty('signal');

        // Check config
        expect(result.config.mark.tooltip).toBe(true);
        expect(result.config.background).toBe('transparent');
    });

    it('should maintain immutability throughout pipeline', () => {
        const specText = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "marks": []
        }`;
        const configText = '{"mark": {"color": "red"}}';

        const originalSpec = specText;
        const originalConfig = configText;

        parseSpec({
            spec: specText,
            config: configText,
            provider: 'vega'
        });

        expect(specText).toBe(originalSpec);
        expect(configText).toBe(originalConfig);
    });
});

describe('compileCleanVgSpec', () => {
    it('should produce clean vgSpec without denebContainer for Vega-Lite', () => {
        const spec = {
            $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
            data: { name: 'table' },
            mark: 'bar',
            encoding: {
                x: { field: 'a', type: 'ordinal' },
                y: { field: 'b', type: 'quantitative' }
            }
        };

        const vgSpec = compileCleanVgSpec(spec as any, {});

        expect(vgSpec).toBeDefined();
        const vgSpecStr = JSON.stringify(vgSpec);
        expect(vgSpecStr).not.toContain(SIGNAL_DENEB_CONTAINER);
    });

    it('keeps the deneb key out of the compiled spec config', () => {
        const spec = {
            data: { name: 'table' },
            mark: 'bar',
            encoding: { x: { field: 'a', type: 'ordinal' } }
        } as unknown as TopLevelSpec;
        const axis = { labelFont: 'Segoe UI' };

        const withoutDeneb = compileCleanVgSpec(spec, { axis });
        expect(withoutDeneb?.config).toEqual({ axis });

        const withDeneb = compileCleanVgSpec(spec, {
            axis,
            deneb: { bindings: { orient: 'top' } }
        });
        expect(withDeneb?.config).toEqual({ axis });
        expect(withDeneb?.config).not.toHaveProperty('deneb');
    });

    it('should return undefined for invalid spec', () => {
        const result = compileCleanVgSpec({} as any, {});
        expect(result).toBeUndefined();
    });
});

describe('parseSpec bound signals', () => {
    const containerDimensions = { width: 400, height: 300 };

    it('records the bound signals of a Vega spec', () => {
        const result = parseSpec({
            spec: JSON.stringify({
                $schema: 'https://vega.github.io/schema/vega/v6.json',
                signals: [
                    { name: 'plain', value: 1 },
                    { name: 'slider', value: 5, bind: { input: 'range' } }
                ],
                marks: []
            }),
            provider: 'vega',
            containerDimensions
        });
        expect(result.status).toBe('valid');
        expect(result.boundSignals.map((signal) => signal.name)).toEqual([
            'slider'
        ]);
    });

    it('records the bound signals of a Vega-Lite spec from its compiled Vega', () => {
        const result = parseSpec({
            spec: JSON.stringify({
                data: { values: [{ a: 1 }] },
                params: [
                    {
                        name: 'opacityVal',
                        value: 0.5,
                        bind: { input: 'range', min: 0, max: 1 }
                    }
                ],
                mark: 'point',
                encoding: { x: { field: 'a', type: 'quantitative' } }
            }),
            provider: 'vegaLite',
            containerDimensions
        });
        expect(result.status).toBe('valid');
        expect(result.boundSignals.map((signal) => signal.name)).toEqual([
            'opacityVal'
        ]);
    });

    it('records no bound signals when the spec fails to parse', () => {
        const result = parseSpec({
            spec: '{ not json',
            provider: 'vega',
            containerDimensions
        });
        expect(result.status).toBe('error');
        expect(result.boundSignals).toEqual([]);
    });

    it('records no bound signals when the config fails to parse', () => {
        const result = parseSpec({
            spec: '{ "marks": [] }',
            config: '{ not json',
            provider: 'vega',
            containerDimensions
        });
        expect(result.status).toBe('error');
        expect(result.boundSignals).toEqual([]);
    });

    it('records no bound signals when validation fails', () => {
        const result = parseSpec({
            spec: JSON.stringify({
                signals: [
                    { name: 'slider', value: 5, bind: { input: 'range' } },
                    { name: 'slider', value: 1 }
                ],
                marks: []
            }),
            provider: 'vega',
            containerDimensions
        });
        expect(result.status).toBe('error');
        expect(result.boundSignals).toEqual([]);
    });
});

describe('parseSpec bindings settings', () => {
    const spec = JSON.stringify({
        $schema: 'https://vega.github.io/schema/vega/v6.json',
        marks: []
    });
    const containerDimensions = { width: 400, height: 300 };
    const configWith = (bindings: object) =>
        JSON.stringify({ padding: 5, deneb: { bindings } });

    it('returns the default settings when the config has no deneb key', () => {
        const result = parseSpec({
            spec,
            provider: 'vega',
            containerDimensions
        });
        expect(result.bindingsSettings).toEqual({
            orient: 'bottom',
            float: false,
            collapsible: true,
            collapsed: false,
            maxSize: 0.4
        });
    });

    it('reads deneb.bindings and removes the deneb key from the config', () => {
        const result = parseSpec({
            spec,
            config: configWith({ orient: 'left', float: true }),
            provider: 'vega',
            containerDimensions
        });
        expect(result.status).toBe('valid');
        expect(result.bindingsSettings).toMatchObject({
            orient: 'left',
            float: true
        });
        expect(result.config).not.toHaveProperty('deneb');
        expect(result.config.padding).toBe(5);
    });

    it('adds a warning for an invalid setting and uses the default', () => {
        const result = parseSpec({
            spec,
            config: configWith({ orient: 'middle' }),
            provider: 'vega',
            containerDimensions
        });
        expect(result.status).toBe('valid');
        expect(result.bindingsSettings.orient).toBe('bottom');
        expect(
            result.warnings.some((warning) =>
                warning.includes('deneb.bindings.orient')
            )
        ).toBe(true);
    });

    it('does not let the deneb key reach schema validation', () => {
        const schemaValidator = vi.fn(() => ({ valid: true, warnings: [] }));
        parseSpec({
            spec,
            config: configWith({ orient: 'left' }),
            provider: 'vega',
            containerDimensions,
            schemaValidator
        });
        expect(schemaValidator).toHaveBeenCalledTimes(1);
        const validated = schemaValidator.mock.calls[0] as unknown as [
            { config: object }
        ];
        expect(validated[0].config).not.toHaveProperty('deneb');
    });

    it('accepts a Vega-Lite spec whose config carries the deneb key, and removes the key', () => {
        const result = parseSpec({
            spec: JSON.stringify({
                data: { values: [{ a: 1 }] },
                mark: 'point',
                encoding: { x: { field: 'a', type: 'quantitative' } }
            }),
            config: configWith({ orient: 'top' }),
            provider: 'vegaLite',
            containerDimensions
        });
        expect(result.status).toBe('valid');
        expect(result.bindingsSettings.orient).toBe('top');
        expect(result.config).not.toHaveProperty('deneb');
    });

    describe("in the spec's own config", () => {
        const vegaLiteSpecWith = (config: object) =>
            JSON.stringify({
                data: { values: [{ a: 1 }] },
                mark: 'point',
                encoding: { x: { field: 'a', type: 'quantitative' } },
                config
            });
        const vegaSpecWith = (config: object) =>
            JSON.stringify({ marks: [], config });

        it.each([
            ['vegaLite', vegaLiteSpecWith],
            ['vega', vegaSpecWith]
        ] as const)(
            'reads deneb.bindings from a %s spec and removes the key from the spec, keeping the rest of its config',
            (provider, specWith) => {
                const result = parseSpec({
                    spec: specWith({
                        background: 'red',
                        deneb: { bindings: { orient: 'right' } }
                    }),
                    provider,
                    containerDimensions
                });
                expect(result.status).toBe('valid');
                expect(result.bindingsSettings.orient).toBe('right');
                expect(result.spec.config).toEqual({ background: 'red' });
            }
        );

        it("lets the spec's own settings win over the config document's, setting by setting", () => {
            const result = parseSpec({
                spec: vegaSpecWith({
                    deneb: { bindings: { orient: 'left', float: true } }
                }),
                config: configWith({
                    orient: 'top',
                    accentColor: '#00aa00'
                }),
                provider: 'vega',
                containerDimensions
            });
            expect(result.bindingsSettings).toMatchObject({
                orient: 'left',
                float: true,
                accentColor: '#00aa00'
            });
            expect(result.config).not.toHaveProperty('deneb');
            expect(result.config.padding).toBe(5);
        });

        it('warns about an invalid setting in the spec and uses the default', () => {
            const result = parseSpec({
                spec: vegaSpecWith({
                    deneb: { bindings: { orient: 'middle' } }
                }),
                config: configWith({ orient: 'top' }),
                provider: 'vega',
                containerDimensions
            });
            expect(result.bindingsSettings.orient).toBe('bottom');
            expect(
                result.warnings.some((warning) =>
                    warning.includes('deneb.bindings.orient')
                )
            ).toBe(true);
        });

        it('leaves a spec whose config has no deneb key as it is', () => {
            const result = parseSpec({
                spec: vegaSpecWith({ background: 'red' }),
                config: configWith({ orient: 'top' }),
                provider: 'vega',
                containerDimensions
            });
            expect(result.bindingsSettings.orient).toBe('top');
            expect(result.spec.config).toEqual({ background: 'red' });
        });
    });

    it('returns the default settings when the spec fails to parse', () => {
        const result = parseSpec({
            spec: '{ not json',
            config: configWith({ orient: 'left' }),
            provider: 'vega',
            containerDimensions
        });
        expect(result.status).toBe('error');
        expect(result.bindingsSettings.orient).toBe('bottom');
    });

    it('keeps the settings that were read when validation fails', () => {
        const result = parseSpec({
            spec: JSON.stringify({
                signals: [
                    { name: 'twice', value: 1 },
                    { name: 'twice', value: 2 }
                ],
                marks: []
            }),
            config: configWith({ orient: 'left' }),
            provider: 'vega',
            containerDimensions
        });
        expect(result.status).toBe('error');
        expect(result.bindingsSettings.orient).toBe('left');
        expect(result.config).not.toHaveProperty('deneb');
    });
});

describe('parseSpec: denebData', () => {
    const namedDenebData = (spec: unknown) =>
        (
            spec as { signals?: Array<{ name: string; value?: unknown }> }
        ).signals?.filter((entry) => entry.name === 'denebData');

    it('lets a Vega spec read denebData in an expression', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "signals": [
                { "name": "rows", "update": "denebData.dataset.rowCount" }
            ],
            "marks": []
        }`;
        const result = parseSpec({ spec, provider: 'vega' });
        expect(result.status).toBe('valid');
        expect(result.patchedDenebData).toBe(true);
    });

    it('lets a Vega-Lite spec read denebData in an expression', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
            "data": { "name": "dataset" },
            "mark": "bar",
            "encoding": {
                "opacity": {
                    "condition": {
                        "test": "denebData.dataset.isTruncated",
                        "value": 0.5
                    },
                    "value": 1
                }
            }
        }`;
        const result = parseSpec({ spec, provider: 'vegaLite' });
        expect(result.status).toBe('valid');
        expect(result.patchedDenebData).toBe(true);
    });

    it('records that a spec with its own denebData signal keeps it', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega/v5.json",
            "signals": [{ "name": "denebData", "value": 1 }],
            "marks": []
        }`;
        const result = parseSpec({ spec, provider: 'vega' });
        expect(result.status).toBe('valid');
        expect(result.patchedDenebData).toBe(false);
        expect(namedDenebData(result.spec)).toEqual([
            { name: 'denebData', value: 1 }
        ]);
    });

    it('records that a Vega-Lite spec with its own denebData param keeps it', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
            "data": { "name": "dataset" },
            "params": [{ "name": "denebData", "value": 1 }],
            "mark": "bar"
        }`;
        const result = parseSpec({ spec, provider: 'vegaLite' });
        expect(result.status).toBe('valid');
        expect(result.patchedDenebData).toBe(false);
    });

    it('records that a Vega-Lite spec with a denebData param in a nested view keeps it', () => {
        const spec = `{
            "$schema": "https://vega.github.io/schema/vega-lite/v5.json",
            "data": { "name": "dataset" },
            "layer": [
                {
                    "params": [{ "name": "denebData", "value": 3 }],
                    "mark": "bar"
                }
            ]
        }`;
        const result = parseSpec({ spec, provider: 'vegaLite' });
        expect(result.status).toBe('valid');
        expect(result.patchedDenebData).toBe(false);
    });

    it('reports no denebData patch when the spec does not parse', () => {
        const result = parseSpec({ spec: '{', provider: 'vega' });
        expect(result.status).toBe('error');
        expect(result.patchedDenebData).toBe(false);
    });
});
