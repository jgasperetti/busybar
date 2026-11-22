import { renderMeetingDisplay } from "./frame.js";
import { copyMeetings, meetingDisplay } from "./meetings.js";
import { DeviceResponseError, leaseSeconds } from "./transport.js";

const pollInterval = 1_000;
const retryInterval = 2_000;
const renewAfter = leaseSeconds * 500;

export function createController(transport, {
  now = Date.now,
  schedule = setTimeout,
  cancel = clearTimeout,
  permission = async () => undefined,
  watch = () => () => {},
} = {}) {
  const listeners = new Set();
  let meetings = [];
  let status = "stopped";
  let active = false;
  let disposed = false;
  let pending = false;
  let timer;
  let inFlight;
  let stopping;
  let unwatch;
  let frameMayExist = false;
  let lastDraw;

  function updateStatus(next) {
    if (status === next) return;
    status = next;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        if (globalThis.reportError) globalThis.reportError(error);
        else console.error(error);
      }
    }
  }

  async function sync() {
    try {
      if (!active || stopping) return retryInterval;
      const isUsb = await transport.probe();
      if (!active || stopping) return retryInterval;
      if (!isUsb) {
        lastDraw = undefined;
        updateStatus("waiting-for-usb");
        return retryInterval;
      }

      const time = now();
      const display = meetingDisplay(meetings, time);
      const key = JSON.stringify([display.tone, display.countdown, display.label, display.meeting?.color]);
      if (lastDraw?.key !== key || time - lastDraw.time >= renewAfter || time < lastDraw.time) {
        // A timed-out POST may already have reached the device.
        frameMayExist = true;
        const accepted = await transport.draw(renderMeetingDisplay(display));
        if (!active || stopping) return retryInterval;
        if (!accepted) {
          lastDraw = undefined;
          updateStatus("display-in-use");
          return retryInterval;
        }
        lastDraw = { key, time };
      }
      updateStatus("connected");
      return pollInterval;
    } catch (error) {
      lastDraw = undefined;
      if (!active || stopping) return retryInterval;
      if (error instanceof DeviceResponseError) {
        updateStatus("device-error");
      } else {
        const access = await permission();
        if (active && !stopping) updateStatus(access === "denied" ? "permission-denied" : "waiting-for-usb");
      }
      return retryInterval;
    }
  }

  function wake() {
    if (!active) return;
    cancel(timer);
    pending = true;
    if (inFlight || stopping) return;

    pending = false;
    const started = now();
    // Record the in-flight operation before any notification can reenter the controller.
    inFlight = Promise.resolve().then(sync).then((delay) => {
      inFlight = undefined;
      if (!active || stopping) return;
      if (pending) wake();
      else timer = schedule(wake, Math.max(0, delay - Math.max(0, now() - started)));
    });
  }

  function stop() {
    active = false;
    cancel(timer);
    unwatch?.();
    unwatch = undefined;

    if (!stopping) {
      stopping = (async () => {
        await inFlight;
        const shouldClear = frameMayExist;
        frameMayExist = false;
        lastDraw = undefined;
        if (shouldClear) {
          try {
            if (await transport.probe()) await transport.clear();
          } catch {
            // The firmware lease expires even when the device cannot receive DELETE.
          }
        }
      })().finally(() => {
        stopping = undefined;
        if (active) wake();
      });
    }
    const stopped = stopping;
    updateStatus("stopped");
    return stopped;
  }

  function assertOpen() {
    if (disposed) throw new Error("This Meeting Bar controller was disposed");
  }

  return {
    start() {
      assertOpen();
      if (!active) {
        active = true;
        unwatch = watch(wake);
        updateStatus("connecting");
      }
      wake();
    },

    stop,

    dispose() {
      disposed = true;
      listeners.clear();
      return stop();
    },

    setMeetings(next) {
      assertOpen();
      meetings = copyMeetings(next);
      wake();
    },

    getStatus() {
      return status;
    },

    subscribe(listener) {
      assertOpen();
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
