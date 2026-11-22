import assert from "node:assert/strict";
import { setImmediate as settle } from "node:timers/promises";
import test from "node:test";
import { frameXpm } from "../packages/browser/frame.js";
import { createController } from "../packages/browser/controller.js";
import { createMeetingBar, getMeetingBarPreview } from "@jgasperetti/busybar-browser";
import { DeviceResponseError } from "../packages/browser/transport.js";

function fixture(overrides = {}) {
  const start = 1_700_000_000_000;
  let time = start;
  let next;
  let wake;
  let attached = true;
  const calls = [];
  const frames = [];
  const bar = createController({
    probe: async () => {
      calls.push("probe");
      if (!attached) throw new Error("USB unreachable");
      return true;
    },
    draw: async (frame) => {
      calls.push("draw");
      frames.push(frame);
      return true;
    },
    clear: async () => { calls.push("clear"); },
    ...overrides,
  }, {
    now: () => time,
    schedule: (callback, delay) => { next = { callback, delay }; },
    cancel: () => { next = undefined; },
    watch: (callback) => {
      wake = callback;
      return () => { wake = undefined; };
    },
  });

  return {
    bar, calls, frames, start,
    setAttached: (value) => { attached = value; },
    wake: () => wake?.(),
    advance: async (elapsed = next.delay) => {
      const callback = next.callback;
      time += elapsed;
      callback();
      await settle();
    },
    nextDelay: () => next?.delay,
  };
}

test("starts unplugged and picks up the latest calendar on each reconnect", async () => {
  const f = fixture();
  f.setAttached(false);
  f.bar.start();
  await settle();
  assert.equal(f.bar.getStatus(), "waiting-for-usb");
  assert.deepEqual(f.calls, ["probe"]);

  const first = { id: "first", title: "Design sync", start: f.start + 480_000 };
  f.bar.setMeetings([first]);
  first.title = "Mutation";
  f.setAttached(true);
  await settle();
  assert.equal(f.bar.getStatus(), "connected");
  assert.deepEqual(f.frames[0].frame, getMeetingBarPreview([{ ...first, title: "Design sync" }], f.start).frame);

  f.setAttached(false);
  await f.advance();
  assert.equal(f.bar.getStatus(), "waiting-for-usb");
  const next = { id: "second", title: "Sprint planning", start: f.start + 150_000 };
  f.bar.setMeetings([next]);
  await settle();
  f.setAttached(true);
  await f.advance(31_000);
  assert.equal(f.bar.getStatus(), "connected");
  assert.deepEqual(f.frames[1].frame, getMeetingBarPreview([next], f.start + 32_000).frame);
  await f.bar.dispose();
});

test("probes while the frame is unchanged and renews the firmware lease", async () => {
  const f = fixture();
  f.bar.setMeetings([{ id: "a", title: "Design sync", start: f.start + 480_000 }]);
  f.bar.start();
  await settle();
  for (let seconds = 1; seconds <= 4; seconds += 1) await f.advance();
  assert.equal(f.frames.length, 1);
  assert.equal(f.calls.filter((call) => call === "probe").length, 5);
  await f.advance();
  assert.equal(f.frames.length, 2);
  await f.bar.dispose();
});

test("rechecks USB after an HTTP failure and retries a display in use", async () => {
  let draws = 0;
  const f = fixture({
    draw: async () => {
      f.calls.push("draw");
      draws += 1;
      if (draws === 1) throw new DeviceResponseError("draw", 500);
      return draws > 2;
    },
  });
  f.bar.start();
  await settle();
  assert.equal(f.bar.getStatus(), "device-error");
  await f.advance();
  assert.equal(f.bar.getStatus(), "display-in-use");
  await f.advance();
  assert.equal(f.bar.getStatus(), "connected");
  assert.deepEqual(f.calls, ["probe", "draw", "probe", "draw", "probe", "draw"]);
  await f.bar.dispose();
});

test("stop drains a pending draw and releases it before restart can write", async () => {
  let finishDraw;
  const f = fixture({
    draw: () => {
      f.calls.push("draw");
      if (!finishDraw) return new Promise((resolve) => { finishDraw = resolve; });
      return true;
    },
  });
  f.bar.start();
  await settle();
  f.wake();
  f.wake();
  assert.deepEqual(f.calls, ["probe", "draw"]);
  const stopped = f.bar.stop();
  f.bar.start();
  await settle();
  assert.deepEqual(f.calls, ["probe", "draw"]);
  finishDraw(true);
  await stopped;
  await settle();
  assert.deepEqual(f.calls, ["probe", "draw", "probe", "clear", "probe", "draw"]);
  assert.equal(f.bar.getStatus(), "connected");
  await f.bar.dispose();
  assert.equal(f.nextDelay(), undefined);
  assert.throws(() => f.bar.start(), /disposed/);
});

test("stopping during a probe sends no frame", async () => {
  let finishProbe;
  const f = fixture({
    probe: () => new Promise((resolve) => { finishProbe = resolve; }),
  });
  f.bar.start();
  await settle();
  const stopped = f.bar.stop();
  finishProbe(true);
  await stopped;
  assert.deepEqual(f.calls, []);
  assert.equal(f.bar.getStatus(), "stopped");
});

test("a timed-out write can still require cleanup and a failed clear is attempted once", async () => {
  const f = fixture({
    draw: async () => { throw new DOMException("Timed out", "TimeoutError"); },
    clear: async () => {
      f.calls.push("clear");
      throw new Error("no device");
    },
  });
  f.bar.start();
  await settle();
  assert.equal(f.bar.getStatus(), "waiting-for-usb");
  await f.bar.stop();
  f.wake();
  await f.bar.dispose();
  assert.equal(f.calls.filter((call) => call === "clear").length, 1);
  assert.equal(f.nextDelay(), undefined);
});

test("validates calendar input and renders the two-minute transition", () => {
  assert.throws(() => getMeetingBarPreview([{ title: "Meeting", start: "tomorrow" }]), TypeError);
  assert.throws(() => getMeetingBarPreview(new Array(1)), TypeError);
  assert.throws(() => getMeetingBarPreview([], NaN), TypeError);
  assert.throws(() => createMeetingBar({ applicationName: "a".repeat(33) }), TypeError);
  const meeting = { id: "a", title: "Design sync", start: 120_001 };
  assert.equal(getMeetingBarPreview([meeting], 0).countdown, "3 MIN");
  assert.equal(getMeetingBarPreview([meeting], 1).countdown, "2:00");
  assert.equal(getMeetingBarPreview([meeting], 120_001).countdown, "NOW");
  assert.equal(getMeetingBarPreview([meeting], 180_001).tone, "empty");
  const preview = getMeetingBarPreview([meeting], 1);
  assert.equal(preview.frame.length, preview.height);
  assert(preview.frame.every((row) => row.length === preview.width));
});

test("meeting color overrides the title palette and preserves countdown colors", () => {
  const meeting = { id: "a", title: "Design sync", start: 120_000 };
  const original = getMeetingBarPreview([meeting], 0);
  const colored = getMeetingBarPreview([{ ...meeting, color: "#A245F0" }], 0);
  assert.equal(original.palette.w, "#d7e1df");
  assert.equal(colored.meeting.color, "#a245f0");
  assert.deepEqual(colored.frame, original.frame);
  assert.deepEqual(colored.palette, { ...original.palette, w: "#a245f0" });
  assert.match(frameXpm(colored), /^w c #a245f0$/m);
  for (const color of ["red", "#abc", "#a245f0\n", null]) {
    assert.throws(() => getMeetingBarPreview([{ ...meeting, color }], 0), /#RRGGBB/);
  }
});

test("changing only a meeting's color redraws before the next lease renewal", async () => {
  const f = fixture();
  const meeting = { id: "a", title: "Design sync", start: f.start + 480_000, color: "#ff00ff" };
  f.bar.setMeetings([meeting]);
  f.bar.start();
  await settle();
  f.bar.setMeetings([{ ...meeting, color: "#44CCEE" }]);
  await settle();
  assert.deepEqual(f.frames.map(({ palette }) => palette.w), ["#ff00ff", "#44ccee"]);
  assert.deepEqual(f.frames[0].frame, f.frames[1].frame);
  await f.bar.dispose();
});
