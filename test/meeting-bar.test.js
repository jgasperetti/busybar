import assert from "node:assert/strict";
import { setImmediate as settle } from "node:timers/promises";
import test from "node:test";
import { frameXpm } from "../packages/browser/frame.js";
import { countTopButtonPresses } from "../packages/browser/button-stream.js";
import { createController } from "../packages/browser/controller.js";
import { createMeetingBar, getMeetingBarPreview, nextClockSecond } from "@jgasperetti/busybar-browser";
import { DeviceResponseError, usbTransport } from "../packages/browser/transport.js";

function fixture(overrides = {}, { offset = 0, probeHeadStart = 0 } = {}) {
  const start = 1_700_000_000_000;
  let time = start + offset;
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
      return { accepted: true };
    },
    clear: async () => { calls.push("clear"); },
    ...overrides,
  }, {
    now: () => time,
    probeHeadStart,
    sleep: async (delay) => { time += delay; },
    schedule: (callback, delay) => { next = { callback, delay }; },
    cancel: () => { next = undefined; },
    watch: (callback) => {
      wake = callback;
      return () => { wake = undefined; };
    },
  });

  return {
    bar, calls, frames, start,
    time: () => time,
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
      return { accepted: draws > 2 };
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
      return { accepted: true };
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
  finishDraw({ accepted: true });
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

test("a calibrated draw targets the wall-clock second independent of startup phase", async () => {
  const draws = [];
  const f = fixture({
    draw: async (frame) => {
      draws.push({ frame: frame.frame, time: f.time() });
      return { accepted: true, leadMs: 24 };
    },
  }, { offset: 300, probeHeadStart: 80 });
  const meetings = [{ id: "a", title: "Design sync", start: f.start + 90_000 }];
  f.bar.setMeetings(meetings);
  f.bar.start();
  await settle();

  assert.equal(nextClockSecond(f.time()), f.start + 1_000);
  assert.equal(f.nextDelay(), 596);
  await f.advance();
  assert.equal(draws[1].time, f.start + 976);
  assert.deepEqual(draws[1].frame, getMeetingBarPreview(meetings, f.start + 1_000).frame);
  assert.equal(f.nextDelay(), 920);

  await f.advance(2_075);
  assert.equal(draws[2].time, f.start + 3_051);
  assert.deepEqual(draws[2].frame, getMeetingBarPreview(meetings, f.start + 3_051).frame);
  assert.equal(f.nextDelay(), 845);
  await f.bar.dispose();
});

test("USB transport measures a changed framebuffer and tolerates unsupported readback", async (t) => {
  const meetings = [{ id: "a", title: "Design sync", start: 50_000 }];
  const display = getMeetingBarPreview(meetings, 0);
  const bgr = Object.fromEntries(Object.entries(display.palette).map(([pixel, color]) => [
    pixel, [...Buffer.from(color.slice(1), "hex")].reverse(),
  ]));
  const expected = Buffer.from(display.frame.flatMap((row) => [...row].flatMap((pixel) => bgr[pixel]))).toString("base64");
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("/api/display/draw")) return new Response("OK");
    reads += 1;
    if (reads === 1) return new Response("A".repeat(expected.length));
    if (reads === 2) return new Response(expected);
    return new Response("Unsupported screen readback", { status: 404 });
  });
  const usb = usbTransport("meeting_bar_test");
  const measured = await usb.draw(display, true);
  assert.equal(reads, 2);
  assert.equal(measured.accepted, true);
  assert(measured.leadMs >= 0 && measured.leadMs <= 120);
  assert.deepEqual(await usb.draw(display, true), { accepted: true, leadMs: undefined });
});

test("proportional titles fit the display and abbreviate longer names with an ellipsis", () => {
  const meeting = { id: "a", title: "Sprint planning", start: 120_000 };
  const complete = getMeetingBarPreview([meeting], 0);
  assert.doesNotMatch(complete.frame[5], /w\.w\.w\.*$/);
  const abbreviated = getMeetingBarPreview([{ ...meeting, title: "MWW Engineering and Roadmap Planning" }], 0);
  assert.match(abbreviated.frame[5], /w\.w\.w\.*$/);

  for (const seconds of [0, 58, 120, 480, 3_540, 359_940, 8.64e12]) {
    const { frame } = getMeetingBarPreview([{ ...meeting, start: seconds * 1_000 }], 0);
    assert.equal(frame.length, 16);
    assert(frame.every((row) => /^[.wga]{72}$/.test(row)));
    assert.equal(frame[6], ".".repeat(72));
    assert(frame.slice(7).some((row) => /[ga]/.test(row)));
  }
});

test("decodes only Start/Pause presses from mixed firmware updates", () => {
  const fromHex = (hex) => Buffer.from(hex, "hex");
  const timestamp = fromHex("090001020304050607");
  const press = fromHex("12065a040a020802");
  const release = fromHex("12085a060a0408021001");
  const backPress = fromHex("12065a040a020801");
  const screen = fromHex("12055203010203");
  const encoder = fromHex("12065a041a020802");
  assert.equal(countTopButtonPresses(Buffer.concat([timestamp, screen, backPress, press, release, encoder, press])), 2);
  assert.equal(countTopButtonPresses(fromHex("12085a060a0408021000")), 1); // Explicit PRESS enum.
  assert.throws(() => countTopButtonPresses(press.subarray(0, -1)), RangeError);
});

test("shares the button stream, retries while the display is busy, and closes on USB loss", async () => {
  const sockets = [];
  const events = [];
  const f = fixture({
    draw: async () => ({ accepted: false }),
    openButtonStream: (press, closed) => {
      const socket = { press, closed, closing: false };
      sockets.push(socket);
      return () => { socket.closing = true; };
    },
  });
  f.bar.start();
  await settle();
  assert.equal(f.bar.getStatus(), "display-in-use");
  assert.equal(sockets.length, 0);

  const unsubscribeFirst = f.bar.onButtonPress((event) => events.push(["first", event]));
  const unsubscribeSecond = f.bar.onButtonPress((event) => events.push(["second", event]));
  await settle();
  assert.equal(sockets.length, 1);
  sockets[0].press();
  assert.deepEqual(events, [
    ["first", { button: "start", receivedAt: f.start }],
    ["second", { button: "start", receivedAt: f.start }],
  ]);
  unsubscribeFirst();
  assert.equal(sockets[0].closing, false);

  sockets[0].closed();
  await f.advance();
  assert.equal(sockets.length, 2);
  f.setAttached(false);
  await f.advance();
  assert.equal(sockets[1].closing, true);
  sockets[1].press();
  assert.equal(events.length, 2);

  f.setAttached(true);
  await f.advance();
  assert.equal(sockets.length, 3);
  sockets[2].press();
  assert.equal(events[2][0], "second");
  unsubscribeSecond();
  assert.equal(sockets[2].closing, true);

  f.bar.onButtonPress(() => {});
  await settle();
  assert.equal(sockets.length, 4);
  await f.bar.stop();
  assert.equal(sockets[3].closing, true);
  await f.bar.dispose();
});
