# Meeting Bar

Meeting Bar shows the time to the next calendar event on the BUSY Bar front display. The demo uses mock events. It shows whole minutes until 2:00, counts down in seconds for the final two minutes, and shows NOW for one minute before moving to the next meeting.

## Run the demo

```sh
npm ci
npm run dev -- --port 3137
```

Open http://127.0.0.1:3137 in Chrome. Enter a meeting title and choose a color or paste a hex value to see the result live. Use the demo buttons to try each countdown state. Press Start/Pause on the connected Bar to see the press count and time. The demo uses the same browser package as an integrated calendar app. Run `npm test` for the countdown and USB lifecycle tests.

## Calendar app integration

Install the dependency-free browser package and pass it timed calendar events. See the [browser API and integration example](packages/browser/README.md).

## Caddy preview

Open https://mini.jeg.io/meeting-bar/ from a Tailscale device enrolled with the existing Caddy client certificate. In Chrome, choose **Connect BUSY Bar** and allow local network access if prompted.

Build the hosted version with `MEETING_BAR_TARGET=caddy npm run build`. The build sets the Next.js base path to `/meeting-bar`. Copy `.next-caddy/standalone` into a release directory and copy `.next-caddy/static` into that release's `.next-caddy/static`. The Mac mini runs the release's `server.js` with the `io.jeg.meeting-bar` launch agent on `127.0.0.1:3138`. Caddy proxies the path and its assets inside the existing mTLS allowlist.
