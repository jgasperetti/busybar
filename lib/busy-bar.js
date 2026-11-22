import { frameXpm } from "./frame.js";

const address = "http://10.0.4.20";
const applicationName = "meeting_bar";
const drawPath = "/api/display/draw";

async function request(path, options = {}) {
  return fetch(address + path, {
    ...options,
    credentials: "omit",
    cache: "no-store",
    targetAddressSpace: "local",
    redirect: "error",
    signal: AbortSignal.timeout(1_800),
  });
}

export async function checkUsb() {
  const response = await request("/api/transport");
  if (!response.ok || (await response.json()).type !== "usb") {
    throw new Error("USB connection unavailable");
  }
}

export function showFrame(frame) {
  return request(drawPath, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      application_name: applicationName,
      priority: 20,
      elements: [{
        id: "front",
        type: "xpmbitmap",
        display: "front",
        timeout: 10,
        data: frameXpm(frame),
      }],
    }),
  });
}

export function clearFrame() {
  return request(`${drawPath}?application_name=${applicationName}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ application_name: applicationName, element_ids: ["front"] }),
  });
}
