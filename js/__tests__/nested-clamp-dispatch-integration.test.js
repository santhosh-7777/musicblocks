/**
 * @license
 * MusicBlocks
 * Copyright (C) 2026 Music Blocks Contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * A clamp nested inside another clamp of the same kind must not take over the outer
 * clamp's end listener: each end has to undo only what its own clamp did.
 */

global._ = str => str;
global.Notation = jest.fn().mockImplementation(() => ({}));
global.Synth = jest.fn().mockImplementation(() => ({}));
global.Singer = {};
global.last = arr => arr[arr.length - 1];
global.DRUMNAMES = [
    ["kick drum", "kick drum"],
    ["snare drum", "snare drum"]
];
global.DEFAULTDRUM = "kick drum";

jest.mock("tone", () => ({
    UserMedia: jest.fn().mockImplementation(() => ({
        open: jest.fn()
    }))
}));

global.EmbeddedGraphicsScheduler =
    require("../embedded-graphics-scheduler").EmbeddedGraphicsScheduler;

Object.assign(global, require("../logoconstants"));

const { Logo } = require("../logo");
const setupRhythmActions = require("../turtleactions/RhythmActions");
const setupDrumActions = require("../turtleactions/DrumActions");

function createTurtle() {
    return {
        singer: {
            beatFactor: 1,
            dotCount: 0,
            drumStyle: [],
            pitchDrumTable: {},
            inNoteBlock: [],
            inDuplicate: false,
            backward: [],
            suppressOutput: true,
            justCounting: [],
            tie: false,
            tieNotePitches: [],
            tieNoteExtras: [],
            tieCarryOver: 0,
            tieFirstDrums: [],
            bpm: []
        },
        painter: { closeSVG: jest.fn() },
        queue: [],
        parentFlowQueue: [],
        listeners: {},
        butNotThese: {},
        endOfClampSignals: {}
    };
}

function flowBlock(name, connections, flow, args = 0) {
    return {
        name,
        connections,
        protoblock: { args, dockTypes: [null], flow: flow || (() => null) },
        isValueBlock: () => false,
        isArgBlock: () => false
    };
}

function valueBlock(name, value, parent) {
    return {
        name,
        value,
        connections: [parent],
        protoblock: { parameter: false, dockTypes: ["anyout"] },
        isValueBlock: () => true,
        isArgBlock: () => false
    };
}

describe("nested clamps of the same kind", () => {
    let logo;
    let turtle;
    let snapshots;

    // outer (0) holds inner (2), which holds a probe; a probe follows each clamp's hidden block.
    const run = (name, outerArg, innerArg, flow, snapshot) => {
        const probe = (parent, next) =>
            flowBlock("probe", [parent, next], () => {
                snapshots.push(snapshot());
                return null;
            });
        const clamp = (parent, arg, child, next) =>
            flowBlock(
                name,
                [parent, arg, child, next],
                (args, l, t, blk) => {
                    flow(args[0], t, blk);
                    return [args[1], 1];
                },
                2
            );

        const blocks = [
            clamp(null, 1, 2, 7),
            valueBlock(typeof outerArg === "number" ? "number" : "text", outerArg, 0),
            clamp(0, 3, 4, 5),
            valueBlock(typeof innerArg === "number" ? "number" : "text", innerArg, 2),
            probe(2, null),
            flowBlock("hidden", [2, 6]),
            probe(5, null),
            flowBlock("hidden", [0, 8]),
            probe(7, null)
        ];
        logo.blockList = blocks;
        logo.activity.blocks.blockList = blocks;
        logo.runFromBlockNow(logo, 0, 0, 1, null);
    };

    beforeEach(() => {
        turtle = createTurtle();
        snapshots = [];
        const activity = {
            blocks: { blockList: [], sameGeneration: jest.fn(() => false) },
            turtles: {
                turtleList: [turtle],
                ithTurtle: jest.fn(() => turtle),
                getTurtle: jest.fn(() => turtle),
                running: jest.fn(() => false)
            },
            stage: {
                addEventListener: jest.fn(),
                removeEventListener: jest.fn(),
                dispatchEvent: jest.fn(name => turtle.listeners[name]?.())
            },
            errorMsg: jest.fn(),
            onStopTurtle: jest.fn()
        };
        logo = new Logo(activity);
        activity.logo = logo;
        activity.logo.notation = {
            notationRemoveTie: jest.fn(),
            notationStaging: { 0: [] }
        };
        turtle.doWait = jest.fn();
        setupRhythmActions(activity);
        setupDrumActions(activity);
    });

    test("dot: each end restores its own dot count", () => {
        run("rhythmicdot2", 1, 2, Singer.RhythmActions.doRhythmicDot, () => [
            turtle.singer.dotCount,
            turtle.singer.beatFactor
        ]);

        expect(snapshots).toEqual([
            [3, 1 / 1.875],
            [1, 1 / 1.5],
            [0, 1]
        ]);
    });

    test("set drum: a mapping made inside the outer clamp does not outlive it", () => {
        const setDrum = Singer.DrumActions.setDrum;
        run(
            "setdrum",
            "kick drum",
            "snare drum",
            (drum, t, blk) => {
                setDrum(drum, t, blk);
                if (drum === "kick drum") turtle.singer.pitchDrumTable.C4 = drum;
            },
            () => ({ ...turtle.singer.pitchDrumTable })
        );

        expect(snapshots[1]).toEqual({ C4: "kick drum" });
        expect(snapshots[2]).toEqual({});
    });

    test("tie: outer tie is preserved when inner clamp completes", () => {
        const tieSnapshots = [];
        const probe = (parent, next) =>
            flowBlock("probe", [parent, next], () => {
                tieSnapshots.push(turtle.singer.tie);
                return null;
            });
        const tieClamp = (parent, child, next) =>
            flowBlock(
                "tie",
                [parent, child, next],
                (args, l, t, blk) => {
                    Singer.RhythmActions.doTie(t, blk);
                    return [args[0], 1];
                },
                1
            );

        // outer tie (0) -> inner tie (1) -> probe (2) -> inner hidden (3) -> probe (4) -> outer hidden (5) -> probe (6)
        const blocks = [
            tieClamp(null, 1, 5),
            tieClamp(0, 2, 3),
            probe(1, null),
            flowBlock("hidden", [1, 4]),
            probe(3, null),
            flowBlock("hidden", [0, 6]),
            probe(5, null)
        ];
        logo.blockList = blocks;
        logo.activity.blocks.blockList = blocks;
        logo.runFromBlockNow(logo, 0, 0, 1, null);

        // Before fix: inner tie exit dispatched inner listener which set tie = false at probe(4) -> [true, false, false].
        // With defensive runtime fix: outer tie remains active across inner clamp exit -> [true, true, false].
        expect(tieSnapshots).toEqual([true, true, false]);
    });

    test("tie: three levels of nested tie clamps preserve outer state until outermost exit", () => {
        const tieSnapshots = [];
        const probe = (parent, next) =>
            flowBlock("probe", [parent, next], () => {
                tieSnapshots.push(turtle.singer.tie);
                return null;
            });
        const tieClamp = (parent, child, next) =>
            flowBlock(
                "tie",
                [parent, child, next],
                (args, l, t, blk) => {
                    Singer.RhythmActions.doTie(t, blk);
                    return [args[0], 1];
                },
                1
            );

        // Level 1 (outer: 0) -> Level 2 (mid: 1) -> Level 3 (inner: 2) -> probe (3)
        // -> inner hidden (4) -> probe (5) -> mid hidden (6) -> probe (7) -> outer hidden (8) -> probe (9)
        const blocks = [
            tieClamp(null, 1, 8), // 0: outer tie (child 1, next 8)
            tieClamp(0, 2, 6), // 1: mid tie (child 2, next 6)
            tieClamp(1, 3, 4), // 2: inner tie (child 3, next 4)
            probe(2, null), // 3: probe inside inner tie
            flowBlock("hidden", [2, 5]), // 4: inner hidden exit -> next 5
            probe(4, null), // 5: probe after inner exit
            flowBlock("hidden", [1, 7]), // 6: mid hidden exit -> next 7
            probe(6, null), // 7: probe after mid exit
            flowBlock("hidden", [0, 9]), // 8: outer hidden exit -> next 9
            probe(8, null) // 9: probe after outer exit
        ];

        logo.blockList = blocks;
        logo.activity.blocks.blockList = blocks;
        logo.runFromBlockNow(logo, 0, 0, 1, null);

        // Tie must remain true inside inner, after inner exits, after mid exits, and only become false after outer exits
        expect(tieSnapshots).toEqual([true, true, true, false]);
    });

    test("recursive execution closes all inner callbacks before outer callbacks", () => {
        const events = [];
        let depth = 0;
        const recurse = flowBlock("recurse", [1, null], () => {
            if (depth === 1) return [1, 1];
            events.push("base");
            return null;
        });
        const clamp = flowBlock(
            "customclamp",
            [0, 2, 3],
            (args, l, t, blk) => {
                const label = ++depth === 1 ? "outer" : "inner";
                l.registerClampListener("first", blk, t, () => {
                    events.push(`${label}:first`);
                    depth--;
                });
                l.registerClampListener("second", blk, t, () => {
                    events.push(`${label}:second`);
                });
                return [args[0], 1];
            },
            1
        );
        const blocks = [
            flowBlock("start", [null, 1]),
            clamp,
            recurse,
            flowBlock("hidden", [1, 4]),
            flowBlock("probe", [3, null], () => {
                events.push(`after:${depth}`);
                return null;
            })
        ];
        logo.blockList = blocks;
        logo.activity.blocks.blockList = blocks;
        logo.runFromBlockNow(logo, 0, 0, 1, null);

        expect(events).toEqual([
            "base",
            "inner:second",
            "inner:first",
            "after:1",
            "outer:second",
            "outer:first",
            "after:0"
        ]);
        expect(turtle.endOfClampSignals[3]).toEqual([]);
        expect(Object.keys(turtle.listeners)).toEqual([]);
    });

    test("step mode preserves recursive clamp execution ownership", () => {
        const events = [];
        let depth = 0;
        const recurse = flowBlock("recurse", [1, null], () => {
            if (depth === 1) return [1, 1];
            events.push("base");
            return null;
        });
        const clamp = flowBlock(
            "customclamp",
            [0, 2, 3],
            (args, l, t, blk) => {
                const label = ++depth === 1 ? "outer" : "inner";
                l.registerClampListener("first", blk, t, () => {
                    events.push(`${label}:first`);
                    depth--;
                });
                l.registerClampListener("second", blk, t, () => {
                    events.push(`${label}:second`);
                });
                return [args[0], 1];
            },
            1
        );
        const blocks = [
            flowBlock("start", [null, 1]),
            clamp,
            recurse,
            flowBlock("hidden", [1, 4]),
            flowBlock("probe", [3, null], () => {
                events.push(`after:${depth}`);
                return null;
            })
        ];
        logo.blockList = blocks;
        logo.activity.blocks.blockList = blocks;
        logo.turtleDelay = TURTLESTEP;
        turtle.waitTime = 0;
        logo.runFromBlockNow(logo, 0, 0, 0, null);
        for (let i = 0; i < 30 && logo.stepQueue[0]?.length; i++) {
            logo.step();
        }
        expect(logo.stepQueue[0] || []).toEqual([]);

        expect(events).toEqual([
            "base",
            "inner:second",
            "inner:first",
            "after:1",
            "outer:second",
            "outer:first",
            "after:0"
        ]);
        expect(turtle.endOfClampSignals[3]).toEqual([]);
        expect(Object.keys(turtle.listeners)).toEqual([]);
    });

    test("early return closes only the returning action's clamp callbacks", () => {
        const events = [];
        const clamp = (parent, child, next, label) =>
            flowBlock(
                "customclamp",
                [parent, child, next],
                (args, l, t, blk) => {
                    l.registerClampListener("first", blk, t, () => events.push(`${label}:first`));
                    l.registerClampListener("second", blk, t, () => events.push(`${label}:second`));
                    return [args[0], 1];
                },
                1
            );
        const blocks = [
            clamp(null, 1, 7, "outer"),
            flowBlock("do", [0, 6], () => [2, 1]),
            clamp(1, 3, 4, "inner"),
            flowBlock("return", [2, null], () => [null, 0, true]),
            flowBlock("hidden", [2, 5]),
            flowBlock("probe", [4, null], () => events.push("unexpected")),
            flowBlock("probe", [1, null], () => {
                events.push("caller");
                return null;
            }),
            flowBlock("hidden", [0, 8]),
            flowBlock("probe", [7, null], () => {
                events.push("done");
                return null;
            })
        ];
        logo.blockList = blocks;
        logo.activity.blocks.blockList = blocks;
        logo.runFromBlockNow(logo, 0, 0, 1, null);
        expect(events).toEqual([
            "inner:second",
            "inner:first",
            "caller",
            "outer:second",
            "outer:first",
            "done"
        ]);
        expect(Object.keys(turtle.listeners)).toEqual([]);
    });

    test("notation export preserves recursive clamp execution ownership", () => {
        const events = [];
        let depth = 0;
        const recurse = flowBlock("recurse", [1, null], () => {
            if (depth === 1) return [1, 1];
            events.push("base");
            return null;
        });
        const clamp = flowBlock(
            "customclamp",
            [0, 2, 3],
            (args, l, t, blk) => {
                const label = ++depth === 1 ? "outer" : "inner";
                l.registerClampListener("first", blk, t, () => {
                    events.push(`${label}:first`);
                    depth--;
                });
                l.registerClampListener("second", blk, t, () => {
                    events.push(`${label}:second`);
                });
                return [args[0], 1];
            },
            1
        );
        const blocks = [
            flowBlock("start", [null, 1]),
            clamp,
            recurse,
            flowBlock("hidden", [1, 4]),
            flowBlock("probe", [3, null], () => {
                events.push(`after:${depth}`);
                return null;
            })
        ];
        logo.blockList = blocks;
        logo.activity.blocks.blockList = blocks;
        logo.runningLilypond = true;
        turtle.waitTime = 0;
        turtle.singer.turtleTime = 0;
        logo._resetExportSteps();
        logo._exportStepsPending = true;
        logo.runFromBlock(logo, 0, 0, 0, null);
        logo._runExportSteps();
        expect(logo._exportSteps).toEqual([]);

        expect(events).toEqual([
            "base",
            "inner:second",
            "inner:first",
            "after:1",
            "outer:second",
            "outer:first",
            "after:0"
        ]);
        expect(turtle.endOfClampSignals[3]).toEqual([]);
        expect(Object.keys(turtle.listeners)).toEqual([]);
    });

    test("resuming a delayed block forwards its execution scope", () => {
        const scope = ["inner"];
        turtle.delayTimeout = 123;
        turtle.delayParameters = { blk: 4, flow: 0, arg: null, clampSignals: scope };
        jest.spyOn(logo._timerManager, "clearTimeout").mockImplementation(() => {});
        const run = jest.spyOn(logo, "runFromBlockNow").mockImplementation(() => {});
        logo.clearTurtleRun(0);
        expect(run).toHaveBeenCalledWith(logo, 0, 4, 0, null, undefined, scope);
        expect(turtle.delayParameters).toBeNull();
        expect(turtle.delayTimeout).toBeNull();
    });

    test("legacy and helper registrations share the execution exit", () => {
        const events = [];
        const blocks = [
            flowBlock("start", [null, 1]),
            flowBlock(
                "customclamp",
                [0, 2, 3],
                (args, l, t, blk) => {
                    l.setDispatchBlock(blk, t, "legacy");
                    l.setTurtleListener(t, "legacy", () => events.push("legacy"));
                    l.registerClampListener("helper", blk, t, () => events.push("helper"));
                    return [args[0], 1];
                },
                1
            ),
            flowBlock("body", [1, null], () => events.push("body") && null),
            flowBlock("hidden", [1, 4]),
            flowBlock("probe", [3, null], () => events.push("after") && null)
        ];
        logo.blockList = blocks;
        logo.activity.blocks.blockList = blocks;
        logo.runFromBlockNow(logo, 0, 0, 1, null);
        expect(events).toEqual(["body", "helper", "legacy", "after"]);
        expect(turtle.endOfClampSignals[3]).toEqual([]);
    });

    test("backward registration selects the preceding exit when reversing flow", () => {
        const blocks = [
            flowBlock("backward", [null, 1, 3]),
            flowBlock("customclamp", [0, 2, 3]),
            flowBlock("body", [1, null]),
            flowBlock("hidden", [1, null])
        ];
        logo.blockList = blocks;
        logo.activity.blocks.blockList = blocks;
        turtle.singer.backward = [0];
        logo.activity.blocks.sameGeneration.mockReturnValue(true);
        const callback = jest.fn();
        const name = logo.registerClampListener("reverse", 1, 0, callback);
        expect(turtle.endOfClampSignals[0]).toEqual([name]);
        Logo.dispatchClampSignals(turtle.endOfClampSignals[0], logo.stage, turtle.listeners);
        expect(callback).toHaveBeenCalledTimes(1);
        expect(turtle.listeners[name]).toBeUndefined();
    });

    test("stopping clears pending helper callbacks before a fresh execution", () => {
        const blocks = [
            flowBlock("customclamp", [null, 1, 2]),
            flowBlock("body", [0, null]),
            flowBlock("hidden", [0, null])
        ];
        logo.blockList = blocks;
        logo.activity.blocks.blockList = blocks;
        turtle.singer.dropPendingNotes = jest.fn();
        turtle.delayTimeout = null;
        turtle._transportEventId = null;
        turtle.runGeneration = 0;
        turtle.running = false;
        const old = jest.fn();
        const fresh = jest.fn();
        const oldName = logo.registerClampListener("stop", 0, 0, old);
        logo.stopTurtleRun(0);
        expect(old).toHaveBeenCalledTimes(1);
        expect(turtle.listeners[oldName]).toBeUndefined();
        expect(turtle.endOfClampSignals).toEqual({});
        const newName = logo.registerClampListener("stop", 0, 0, fresh);
        expect(newName).not.toBe(oldName);
        Logo.dispatchClampSignals(turtle.endOfClampSignals[2], logo.stage, turtle.listeners);
        expect(fresh).toHaveBeenCalledTimes(1);
        expect(old).toHaveBeenCalledTimes(1);
    });
});
