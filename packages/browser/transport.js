import { openTopButtonStream } from "./button-stream.js";
import { frameXpm } from "./frame.js";

const usbHost = "10.0.4.20";
const usbAddress = `http://${usbHost}`;
const drawPath = "/api/display/draw";
const frameId = "front";

export const leaseSeconds = 10;
export const maxDisplayLeadMs = 120;

export class DeviceResponseError extends Error {
  constructor(operation, status) {
    super(`BUSY Bar ${operation} returned HTTP ${status}`);
    this.status = status;
  }
}

function request(path, { signal = AbortSignal.timeout(1_800), ...options } = {}) {
  return fetch(usbAddress + path, {
    ...options,
    credentials: "omit",
    cache: "no-store",
    targetAddressSpace: "local",
    redirect: "error",
    signal,
  });
}

function encodedFrame(display, channelOffsets) {
  const colors = Object.fromEntries(Object.entries(display.palette).map(([pixel, color]) => [
    pixel,
    String.fromCharCode(...channelOffsets.map((offset) => parseInt(color.slice(offset, offset + 2), 16))),
  ]));
  return btoa(display.frame.map((row) => Array.from(row, (pixel) => colors[pixel]).join("")).join(""));
}

async function measurePresentation(display, sentAt) {
  const timeLeft = Math.floor(maxDisplayLeadMs - (performance.now() - sentAt));
  if (timeLeft <= 0) return undefined;
  const signal = AbortSignal.timeout(timeLeft);
  // Current firmware returns a base64 framebuffer. Accept RGB and BGR channel order.
  const expected = [encodedFrame(display, [1, 3, 5]), encodedFrame(display, [5, 3, 1])];
  let lastOldSample = sentAt;
  try {
    while (!signal.aborted) {
      const startedAt = performance.now();
      const response = await request("/api/screen?display=0", { signal });
      if (!response.ok) return undefined;
      const pixels = (await response.text()).trim();
      if (pixels.length !== expected[0].length) return undefined;
      const sampledAt = (startedAt + performance.now()) / 2;
      if (expected.includes(pixels)) return (lastOldSample + sampledAt) / 2 - sentAt;
      lastOldSample = sampledAt;
      await new Promise((resolve) => setTimeout(resolve, 8));
    }
  } catch {
    // Some firmware or connections do not provide readback. Leave timing uncalibrated.
  }
  return undefined;
}

export function usbTransport(applicationName) {
  return {
    openButtonStream(onPress, onClose) {
      return openTopButtonStream(`ws://${usbHost}/api/status/ws`, onPress, onClose);
    },

    async probe() {
      const response = await request("/api/transport");
      return response.ok && (await response.json()).type === "usb";
    },

    async draw(display, measure = false) {
      const body = JSON.stringify({
        application_name: applicationName,
        priority: 20,
        elements: [{
          id: frameId,
          type: "xpmbitmap",
          display: "front",
          timeout: leaseSeconds,
          data: frameXpm(display),
        }],
      });
      const sentAt = performance.now();
      const response = await request(drawPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (response.status === 409) return { accepted: false };
      if (!response.ok) throw new DeviceResponseError("draw", response.status);
      return { accepted: true, leadMs: measure ? await measurePresentation(display, sentAt) : undefined };
    },

    async clear() {
      const response = await request(`${drawPath}?application_name=${applicationName}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ application_name: applicationName, element_ids: [frameId] }),
      });
      if (!response.ok) throw new DeviceResponseError("clear", response.status);
    },
  };
}
