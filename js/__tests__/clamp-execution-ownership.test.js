/**
 * Regression tests for execution-scoped clamp dispatch.
 */
const { Logo, Queue } = require("../logo");

describe("Execution-scoped clamp dispatch", () => {
    test("closes every callback owned by the inner execution, leaving the outer active", () => {
        const signals = ["outerA", "outerB", "innerA", "innerB"];
        const stage = { dispatchEvent: jest.fn() };
        const listeners = Object.fromEntries(signals.map(name => [name, { clampBlock: 10 }]));

        Logo.dispatchClampSignals(signals, stage, listeners, ["innerA", "innerB"]);
        expect(stage.dispatchEvent.mock.calls).toEqual([["innerB"], ["innerA"]]);
        expect(signals).toEqual(["outerA", "outerB"]);

        Logo.dispatchClampSignals(signals, stage, listeners, ["outerA", "outerB"]);
        expect(stage.dispatchEvent.mock.calls).toEqual([
            ["innerB"],
            ["innerA"],
            ["outerB"],
            ["outerA"]
        ]);
        expect(signals).toEqual([]);
    });

    test("does not dispatch an already consumed or missing signal", () => {
        const signals = ["outer", "inner"];
        const stage = { dispatchEvent: jest.fn() };
        const scope = ["inner", "missing"];

        Logo.dispatchClampSignals(signals, stage, {}, scope);
        Logo.dispatchClampSignals(signals, stage, {}, scope);
        expect(stage.dispatchEvent.mock.calls).toEqual([["inner"]]);
        expect(signals).toEqual(["outer"]);
    });

    test("an explicitly empty scope does not drain another execution", () => {
        const signals = ["outer"];
        const stage = { dispatchEvent: jest.fn() };

        Logo.dispatchClampSignals(signals, stage, {}, []);
        expect(stage.dispatchEvent).not.toHaveBeenCalled();
        expect(signals).toEqual(["outer"]);
    });

    test("recycled queue entries do not retain execution ownership", () => {
        const entry = Queue.obtain(10, 1, 2, null);
        entry.clampSignals = ["old"];
        Queue.recycle(entry);
        const reused = Queue.obtain(20, 1, 3, null);
        expect(reused).toBe(entry);
        expect(reused.clampSignals).toBeNull();
        Queue.recycle(reused);
    });

    test("recycled step items do not retain execution ownership", () => {
        const scope = ["inner"];
        const item = Logo._obtainStepItem(10, 1, null, scope);
        expect(item.clampSignals).toBe(scope);
        Logo._recycleStepItem(item);
        const reused = Logo._obtainStepItem(20, 1, null);
        expect(reused).toBe(item);
        expect(reused.clampSignals).toBeNull();
        Logo._recycleStepItem(reused);
    });

    test("scoped dispatch leaves a legacy signal for its own exit", () => {
        const signals = ["legacy", "owned"];
        const stage = { dispatchEvent: jest.fn() };
        Logo.dispatchClampSignals(signals, stage, {}, ["owned"]);
        expect(signals).toEqual(["legacy"]);
        Logo.dispatchClampSignals(signals, stage, {});
        expect(stage.dispatchEvent.mock.calls).toEqual([["owned"], ["legacy"]]);
        expect(signals).toEqual([]);
    });
});
