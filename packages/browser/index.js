import { createController } from "./controller.js";
import { height, renderMeetingDisplay, width } from "./frame.js";
import { copyMeetings, meetingDisplay } from "./meetings.js";
import { usbTransport } from "./transport.js";

export { nextClockSecond } from "./clock.js";

async function getLocalNetworkPermission() {
  try {
    const result = await navigator.permissions.query({ name: "local-network" });
    return result.state;
  } catch {
    return undefined;
  }
}

function watchBrowser(wake) {
  const sources = [
    [window, "focus"],
    [window, "online"],
    [window, "pageshow"],
    [document, "visibilitychange"],
    [document, "resume"],
  ];
  for (const [target, event] of sources) target.addEventListener(event, wake);
  return () => {
    for (const [target, event] of sources) target.removeEventListener(event, wake);
  };
}

export function createMeetingBar({ applicationName = "meeting_bar" } = {}) {
  if (typeof applicationName !== "string" || !/^[a-zA-Z0-9._-]{1,32}$/.test(applicationName)) {
    throw new TypeError("applicationName must be 1–32 letters, digits, dots, underscores, or hyphens");
  }
  return createController(usbTransport(applicationName), {
    permission: getLocalNetworkPermission,
    watch: watchBrowser,
  });
}

export function getMeetingBarPreview(meetings, now = Date.now()) {
  if (!Number.isFinite(now)) throw new TypeError("now must be an epoch-millisecond timestamp");
  const display = meetingDisplay(copyMeetings(meetings), now);
  return { ...display, width, height, ...renderMeetingDisplay(display) };
}
