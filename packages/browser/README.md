# Meeting Bar browser API

## Integrate with your calendar app

The dependency-free ESM package is in this directory. Generate a tarball from this repo, then install it in the calendar app.

```sh
# In the busybar repo
npm pack --workspace @jgasperetti/busybar-browser

# In the calendar app
npm install /path/to/busybar/jgasperetti-busybar-browser-0.3.0.tgz
```

The package includes [TypeScript definitions](index.d.ts). Bundle it with your app. For an unbundled browser app, serve the package's JavaScript files on the same origin and import from its `index.js`.

```js
import { createMeetingBar } from "@jgasperetti/busybar-browser";

const bar = createMeetingBar({ applicationName: "my_calendar" });
function showStatus() {
  statusElement.textContent = bar.getStatus();
}
const unsubscribe = bar.subscribe(showStatus);
const unsubscribeButton = bar.onButtonPress(({ receivedAt }) => {
  lastPressElement.textContent = new Date(receivedAt).toLocaleTimeString();
});
showStatus();

function syncBarToCalendar(events) {
  // Pass the timed events you want the Bar to consider.
  bar.setMeetings(events.map((event) => ({
    id: event.id,
    title: event.title,
    start: Date.parse(event.startDateTime),
    color: event.color, // Optional #RRGGBB title color
  })));
}

syncBarToCalendar(initialCalendarEvents);
// Call syncBarToCalendar again whenever the calendar data changes.
const ui = new AbortController();
connectButton.addEventListener("click", () => bar.start(), { signal: ui.signal });
pauseButton.addEventListener("click", () => { void bar.stop(); }, { signal: ui.signal });

// When unmounting this view:
async function releaseBar() {
  ui.abort();
  unsubscribe();
  unsubscribeButton();
  await bar.dispose();
}
```

| API | Contract |
| --- | --- |
| `createMeetingBar({ applicationName? })` | Creates a controller with output paused. Use one active controller per Bar. The optional device application ID defaults to `meeting_bar` and accepts up to 32 letters, digits, dots, underscores, or hyphens. |
| `setMeetings(meetings)` | Replaces the schedule with a copy. Each event needs a string `id`, a string `title`, and an integer `start` in Unix epoch milliseconds. Pass an optional `color` as a six-digit RGB hex string such as `#9b51e0`. It colors the meeting title, and the countdown keeps its urgency colors. Use `[]` for an empty calendar. Filter all-day, cancelled, and declined events in the host app as appropriate. Invalid input throws before replacing the schedule. |
| `start()` | Enables output and begins looking for the Bar immediately. Call from a button or other user gesture the first time. Calling it again requests a fresh probe. |
| `stop()` | Pauses polling, waits for the in-flight operation, and attempts to clear this controller's frame. The returned promise settles after cleanup. Output can be restarted. |
| `dispose()` | Stops output, drops subscriptions, and permanently closes the controller. |
| `getStatus()`, `subscribe(callback)` | Read the current status and subscribe to changes. `subscribe` returns an unsubscribe function. |
| `onButtonPress(callback)` | Delivers a live event `{ button: "start", receivedAt }` for the top Start/Pause button. `receivedAt` is epoch milliseconds on the browser’s clock. Returns an unsubscribe function. |
| `nextClockSecond(now?)` | Returns the next whole second in Unix epoch milliseconds. Use it to schedule a foreground preview refresh against the same clock as the controller. |
| `getMeetingBarPreview(meetings, now?)` | Pure preview calculation for a supplied time, defaulting to the current time. Returns the selected event, countdown, and 72 × 16 frame. Map each character of the frame through the returned palette to draw it. |

Status is one of `stopped`, `connecting`, `waiting-for-usb`, `connected`, `display-in-use`, `device-error`, or `permission-denied`. A busy device is retried without raising the widget's priority. A network failure can also indicate browser permission trouble if Chrome does not expose the permission state to the page.

### Top button

The controller listens after `start()` and a successful USB probe. It shares one connection across subscribers and opens it again when USB or the stream reconnects. Presses are live events, so any events missed while the page or stream was disconnected are not replayed. The Bar still handles Start/Pause normally, including when its built-in timer owns the display. [BUSY Bar input publisher](https://github.com/busy-app/busybar-firmware/blob/1.2.3/applications/services/state_publisher/subscriptions.c#L417-L488)

### USB reconnect in Chrome

Serve the host page over HTTPS or localhost. Chrome may ask for Local Network Access when you first click Connect. The browser talks directly to the Bar over USB Ethernet at `10.0.4.20`. After output is enabled, the controller keeps probing even if the Bar starts out unplugged. On reconnect it draws from the latest calendar and current time. A foreground app normally resumes within a few seconds of the OS restoring the USB network.

The controller targets whole seconds of the browser’s system clock. When firmware supports framebuffer readback, it measures how long a draw takes to appear and sends upcoming frames by that amount early. Timer scheduling, network jitter, and display refresh can still affect the exact visible rollover.

The page must remain running. Chrome can throttle, freeze, or discard a background page. The watchdog on the Bar expires the last frame ten seconds after the last successful draw, and the controller checks again immediately on browser resume. When the page is closed, open it and enable output again. [Chrome local network access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access) · [Chrome page lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)
