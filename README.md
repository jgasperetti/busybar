# Meeting Bar

A Next.js prototype for the BUSY Bar front display. The demo starts eight minutes before a mock Design sync. The countdown shows whole minutes until 2:00, then switches to minutes and seconds. Use the demo buttons to preview the final two minutes, the start of a meeting, or an empty calendar. The display advances to the next meeting after showing NOW for one minute.

## Run locally

```sh
npm ci
npm run dev -- --port 3137
```

Open http://127.0.0.1:3137 in Chrome. The page talks directly to the BUSY Bar over USB Ethernet at `10.0.4.20`. It reconnects automatically while the page is running and output is enabled. Pause output to release the front display. If the page closes, the last frame expires within ten seconds.

The browser preview and the USB output share the same 72 × 16 pixel renderer. Mock calendar data is in `lib/meetings.js` and device calls are in `lib/busy-bar.js`.

Keep the Chrome window visible during the demo. Chrome can throttle or suspend the page in the background. A hosted build will need HTTPS and Chrome Local Network Access permission, requested via **Connect BUSY Bar**.

## Caddy preview

Open https://mini.jeg.io/meeting-bar/ from a Tailscale device enrolled with the existing Caddy client certificate. In Chrome, choose **Connect BUSY Bar** and allow local network access if prompted. The browser sends display updates directly to its USB-connected Bar.

Build the hosted version with `MEETING_BAR_TARGET=caddy npm run build`. The build sets the Next.js base path to `/meeting-bar`. Copy `.next-caddy/standalone` into a release directory and copy `.next-caddy/static` into that release's `.next-caddy/static`. The Mac mini runs the release's `server.js` with the `io.jeg.meeting-bar` launch agent on `127.0.0.1:3138`. Caddy proxies the path and its assets inside the existing mTLS allowlist.
