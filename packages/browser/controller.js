import { nextClockSecond } from "./clock.js";
import { renderMeetingDisplay } from "./frame.js";
import { copyMeetings, meetingDisplay } from "./meetings.js";
import { DeviceResponseError, leaseSeconds, maxDisplayLeadMs } from "./transport.js";

const retryInterval = 2_000;
const renewAfter = leaseSeconds * 500;
const measureAgainAfter = 30_000;

export function createController(transport, {
  now = Date.now,
  schedule = setTimeout,
  cancel = clearTimeout,
  sleep = (delay) => new Promise((resolve) => setTimeout(resolve, delay)),
  probeHeadStart = 80,
  permission = async () => undefined,
  watch = () => () => {},
} = {}) {
  const listeners = new Set();
  const buttonListeners = new Set();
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
  let leadMs;
  let samples = 0;
  let lastMeasurementAt = -Infinity;
  let closeButtonStream;
  let retryButtonStreamAt = -Infinity;

  function notify(subscribers, ...args) {
    for (const listener of [...subscribers]) {
      try {
        listener(...args);
      } catch (error) {
        if (globalThis.reportError) globalThis.reportError(error);
        else console.error(error);
      }
    }
  }

  function updateStatus(next) {
    if (status === next) return;
    status = next;
    notify(listeners);
  }

  function connectButtonStream() {
    if (!buttonListeners.size || closeButtonStream || now() < retryButtonStreamAt) return;
    try {
      const close = transport.openButtonStream(() => {
        if (closeButtonStream === close) {
          notify(buttonListeners, Object.freeze({ button: "start", receivedAt: now() }));
        }
      }, () => {
        if (closeButtonStream !== close) return;
        closeButtonStream = undefined;
        retryButtonStreamAt = now() + retryInterval;
      });
      closeButtonStream = close;
    } catch {
      retryButtonStreamAt = now() + retryInterval;
    }
  }

  function disconnectButtonStream() {
    const close = closeButtonStream;
    closeButtonStream = undefined;
    retryButtonStreamAt = -Infinity;
    close?.();
  }

  function resetTiming() {
    lastDraw = undefined;
    leadMs = undefined;
    samples = 0;
    lastMeasurementAt = -Infinity;
  }

  async function sync(boundary) {
    try {
      if (!active || stopping) return;
      const isUsb = await transport.probe();
      if (!active || stopping) return;
      if (!isUsb) {
        resetTiming();
        disconnectButtonStream();
        updateStatus("waiting-for-usb");
        return;
      }
      connectButtonStream();

      const sendAt = boundary === undefined ? undefined : boundary - (leadMs ?? 0);
      if (sendAt !== undefined) {
        const wait = sendAt - now();
        if (wait > 0 && wait <= probeHeadStart && !pending) await sleep(wait);
      }
      if (!active || stopping) return;

      const time = now();
      // Advance only for an intentional, still-current early send.
      const readoutTime = sendAt !== undefined && !pending && time >= sendAt ? Math.max(time, boundary) : time;
      const display = meetingDisplay(meetings, readoutTime);
      const key = JSON.stringify([display.tone, display.countdown, display.label, display.meeting?.color]);
      const changed = lastDraw?.key !== key;
      if (changed || time - lastDraw.time >= renewAfter || time < lastDraw.time) {
        const measure = changed && time - lastMeasurementAt >= (samples < 3 ? 1_000 : measureAgainAfter);
        // A timed-out POST may already have reached the device.
        frameMayExist = true;
        const result = await transport.draw(renderMeetingDisplay(display), measure);
        if (!active || stopping) return;
        const { accepted, leadMs: measured } = result;
        if (!accepted) {
          lastDraw = undefined;
          updateStatus("display-in-use");
          return;
        }
        if (measure) {
          if (Number.isFinite(measured)) {
            const bounded = Math.round(Math.min(maxDisplayLeadMs, Math.max(0, measured)));
            leadMs = leadMs === undefined ? bounded : Math.round(leadMs * 0.7 + bounded * 0.3);
          }
          samples += 1;
          lastMeasurementAt = time;
        }
        lastDraw = { key, time };
      }
      updateStatus("connected");
      return readoutTime;
    } catch (error) {
      resetTiming();
      if (!active || stopping) return;
      if (error instanceof DeviceResponseError) {
        updateStatus("device-error");
      } else {
        disconnectButtonStream();
        const access = await permission();
        if (active && !stopping) updateStatus(access === "denied" ? "permission-denied" : "waiting-for-usb");
      }
    }
  }

  function wake() {
    if (!active) return;
    cancel(timer);
    pending = true;
    if (inFlight || stopping) return;

    run();
  }

  function run(boundary) {
    if (!active || inFlight || stopping) return;
    pending = false;
    // Record the in-flight operation before any notification can reenter the controller.
    inFlight = Promise.resolve().then(() => sync(boundary)).then((readoutTime) => {
      inFlight = undefined;
      if (!active || stopping) return;
      if (pending) {
        wake();
      } else if (readoutTime === undefined) {
        timer = schedule(wake, retryInterval);
      } else {
        const target = nextClockSecond(readoutTime);
        timer = schedule(() => run(target), Math.max(0, target - (leadMs ?? 0) - probeHeadStart - now()));
      }
    });
  }

  function stop() {
    active = false;
    cancel(timer);
    unwatch?.();
    unwatch = undefined;
    disconnectButtonStream();

    if (!stopping) {
      stopping = (async () => {
        await inFlight;
        const shouldClear = frameMayExist;
        frameMayExist = false;
        resetTiming();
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
      buttonListeners.clear();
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

    onButtonPress(listener) {
      assertOpen();
      if (typeof listener !== "function") throw new TypeError("Expected a button press listener");
      buttonListeners.add(listener);
      if (buttonListeners.size === 1) wake();
      return () => {
        buttonListeners.delete(listener);
        if (!buttonListeners.size) disconnectButtonStream();
      };
    },
  };
}
