// The charging halls' door gate (hallDoorGate.ts): the twin's answer read fail-open, and a door open for its car.
import { describe, expect, it } from "vitest";
import { bodyAcross, bodyReachX, doorOpenFor, doorShut, readHallDoorMode, readStuckDoorStalls, type DoorLine } from "./hallDoorGate";

const west: DoorLine = { stallId: "DCFC-03", x: 85.5, y0: 100, y1: 108.8, inward: 1 };

describe("the twin's hall-door answer", () => {
  it("reads working and none as sent, and anything else as held open", () => {
    expect(readHallDoorMode({ hall_doors: { mode: "working" } })).toBe("working");
    expect(readHallDoorMode({ hall_doors: { mode: "none" } })).toBe("none");
    expect(readHallDoorMode({ hall_doors: { mode: "held_open" } })).toBe("held_open");
    expect(readHallDoorMode({})).toBe("held_open");
    expect(readHallDoorMode(null)).toBe("held_open");
    expect(readHallDoorMode({ hall_doors: { mode: "closed_for_good" } })).toBe("held_open");
  });
});

describe("one stall door", () => {
  it("is down when the doors work and no car is near", () => {
    expect(doorShut("working", west, [])).toBe(true);
    expect(doorShut("working", west, [{ x: 95, y: 104, moving: false, stallId: "DCFC-03" }])).toBe(true);   // parked inside
  });
  it("is never down when the doors are held open or not built", () => {
    expect(doorShut("held_open", west, [])).toBe(false);
    expect(doorShut("none", west, [])).toBe(false);
  });
  it("opens for the car that drives to its stall, and not for a car that passes in the lane", () => {
    expect(doorOpenFor(west, [{ x: 80, y: 125, moving: true, stallId: "DCFC-03" }])).toBe(true);
    expect(doorOpenFor(west, [{ x: 80, y: 104, moving: true, stallId: "DCFC-05" }])).toBe(false);          // lane centre, 5.5u out
    expect(doorOpenFor(west, [{ x: 80, y: 160, moving: true, stallId: "DCFC-03" }])).toBe(false);          // still far off
  });
  it("stays open for a car that backs out, until its body is clear of the wall line", () => {
    expect(doorOpenFor(west, [{ x: 93, y: 105, moving: true, stallId: null }])).toBe(true);                // inside, moving
    expect(doorOpenFor(west, [{ x: 83, y: 104, moving: true, stallId: null }])).toBe(true);                // across the line
    expect(doorOpenFor(west, [{ x: 79, y: 104, moving: true, stallId: null }])).toBe(false);               // clear, in the lane
  });
  it("stays open while a body backing out at the stall angle still reaches across the line", () => {
    // nose to the east-north-east (bearing 60, the west column's stall), backing out west-south-west: the body reaches
    // 4.9 cos 30° + 2.0 sin 30° = 5.24u along x, past the square-on 5u (2026-12-03, the spread canopies' back-outs)
    const angled = -Math.PI / 6;
    expect(bodyReachX(angled)).toBeCloseTo(5.24, 2);
    expect(doorOpenFor(west, [{ x: west.x - 5.2, y: 104, moving: true, stallId: null, heading: angled }])).toBe(true);
    expect(doorOpenFor(west, [{ x: west.x - 5.2, y: 104, moving: true, stallId: null }])).toBe(false);   // heading unknown: 5u
    expect(doorOpenFor(west, [{ x: west.x - 6, y: 104, moving: true, stallId: null, heading: angled }])).toBe(false); // clear
    // a car driving north in the lane reaches 2u along x: the square-on 5u still decides, as before
    expect(doorOpenFor(west, [{ x: 80, y: 104, moving: true, stallId: "DCFC-05", heading: -Math.PI / 2 }])).toBe(false);
  });
  it("is open with any body across its line, even one that has stopped", () => {
    expect(doorOpenFor(west, [{ x: 86, y: 104, moving: false, stallId: null }])).toBe(true);
  });
  it("does not open for a car that moves inside the next stall", () => {
    expect(doorOpenFor(west, [{ x: 93, y: 118, moving: true, stallId: "DCFC-04" }])).toBe(false);
  });
});

describe("a stuck door (otto-q-core 0859)", () => {
  it("reads the twin's stuck list, and anything malformed as none stuck", () => {
    expect(readStuckDoorStalls({ hall_doors: { stuck: [{ stall_id: "a" }, { stall_id: "" }, { stall_id: 7 }, {}] } })).toEqual(["a"]);
    expect(readStuckDoorStalls({ hall_doors: { stuck: null } })).toEqual([]);
    expect(readStuckDoorStalls({ hall_doors: null })).toEqual([]);
    expect(readStuckDoorStalls(null)).toEqual([]);
  });
  it("is down in any weather, with the car inside parked or its own car coming", () => {
    expect(doorShut("held_open", west, [], true)).toBe(true);
    expect(doorShut("none", west, [], true)).toBe(true);
    expect(doorShut("working", west, [{ x: 95, y: 104, moving: false, stallId: "DCFC-03" }], true)).toBe(true);
    expect(doorShut("working", west, [{ x: 80, y: 125, moving: true, stallId: "DCFC-03" }], true)).toBe(true);
    expect(doorShut("working", west, [{ x: 93, y: 105, moving: true, stallId: null }], true)).toBe(true);
  });
  it("is never drawn through a car's body across its line", () => {
    const across = [{ x: 86, y: 104, moving: false, stallId: null }];
    expect(bodyAcross(west, across)).toBe(true);
    expect(doorShut("working", west, across, true)).toBe(false);
  });
  it("leaves every other door as it was", () => {
    expect(doorShut("held_open", west, [], false)).toBe(false);
    expect(doorShut("working", west, [], false)).toBe(true);
  });
});
