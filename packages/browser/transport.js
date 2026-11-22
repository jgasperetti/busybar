import { frameXpm } from "./frame.js";

const usbAddress = "http://10.0.4.20";
const drawPath = "/api/display/draw";
const frameId = "front";

export const leaseSeconds = 10;

export class DeviceResponseError extends Error {
  constructor(operation, status) {
    super(`BUSY Bar ${operation} returned HTTP ${status}`);
    this.status = status;
  }
}

function request(path, options) {
  return fetch(usbAddress + path, {
    ...options,
    credentials: "omit",
    cache: "no-store",
    targetAddressSpace: "local",
    redirect: "error",
    signal: AbortSignal.timeout(1_800),
  });
}

export function usbTransport(applicationName) {
  return {
    async probe() {
      const response = await request("/api/transport");
      return response.ok && (await response.json()).type === "usb";
    },

    async draw(display) {
      const response = await request(drawPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          application_name: applicationName,
          priority: 20,
          elements: [{
            id: frameId,
            type: "xpmbitmap",
            display: "front",
            timeout: leaseSeconds,
            data: frameXpm(display),
          }],
        }),
      });
      if (response.status === 409) return false;
      if (!response.ok) throw new DeviceResponseError("draw", response.status);
      return true;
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
