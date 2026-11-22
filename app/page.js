"use client";

import { useEffect, useRef, useState } from "react";
import { clearFrame, checkUsb, showFrame } from "../lib/busy-bar.js";
import { height, meetingFrame, palette, width } from "../lib/frame.js";
import { meetingDisplay, mockMeetings, scenarios } from "../lib/meetings.js";

const deviceStates = {
  checking: "Looking for BUSY Bar",
  connected: "USB connected",
  disconnected: "Waiting for USB",
  blocked: "Device display in use",
  error: "Draw failed",
  off: "Display output paused",
};

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function PixelDisplay({ frame, label }) {
  const canvas = useRef(null);

  useEffect(() => {
    const context = canvas.current.getContext("2d");
    frame.forEach((row, y) => {
      Array.from(row).forEach((pixel, x) => {
        context.fillStyle = palette[pixel];
        context.fillRect(x, y, 1, 1);
      });
    });
  }, [frame]);

  return <canvas ref={canvas} width={width} height={height} role="img" aria-label={label} />;
}

function useBusyBar(schedule) {
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState("checking");
  const shouldDraw = useRef(false);
  const currentSchedule = useRef(schedule);
  const wake = useRef(() => {});

  useEffect(() => {
    currentSchedule.current = schedule;
    wake.current();
  }, [schedule]);

  function setOutput(value) {
    shouldDraw.current = value;
    setEnabled(value);
    setStatus(value ? "checking" : "off");
    wake.current();
  }

  useEffect(() => {
    let timer;
    let disposed = false;
    let running = false;
    let usb = false;
    let drewFrame = false;
    let pending = false;

    async function refresh() {
      if (running || disposed) return;
      running = true;
      pending = false;
      let delay = 1_000;

      try {
        if (!shouldDraw.current) {
          if (drewFrame) await clearFrame();
          drewFrame = false;
          return;
        }
        if (!usb) {
          await checkUsb();
          usb = true;
        }
        if (!shouldDraw.current || !currentSchedule.current || disposed) return;

        const display = meetingDisplay(currentSchedule.current.meetings, Date.now());
        const response = await showFrame(meetingFrame(display));
        if (response.ok) drewFrame = true;
        if (!shouldDraw.current || disposed) return;

        if (response.ok) {
          setStatus("connected");
        } else {
          setStatus(response.status === 409 ? "blocked" : "error");
          delay = 3_000;
        }
      } catch {
        usb = false;
        if (shouldDraw.current && !disposed) setStatus("disconnected");
        delay = 3_000;
      } finally {
        running = false;
        if (!disposed && (shouldDraw.current || pending)) {
          timer = setTimeout(refresh, pending ? 0 : delay);
        }
      }
    }

    function refreshSoon() {
      pending = true;
      clearTimeout(timer);
      void refresh();
    }

    wake.current = refreshSoon;
    window.addEventListener("focus", refreshSoon);
    window.addEventListener("online", refreshSoon);
    document.addEventListener("visibilitychange", refreshSoon);

    if (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost") {
      setOutput(true);
    } else {
      setStatus("off");
      navigator.permissions.query({ name: "local-network" }).then((permission) => {
        if (!disposed && permission.state === "granted") setOutput(true);
      }).catch(() => {});
    }

    return () => {
      disposed = true;
      clearTimeout(timer);
      window.removeEventListener("focus", refreshSoon);
      window.removeEventListener("online", refreshSoon);
      document.removeEventListener("visibilitychange", refreshSoon);
    };
  }, []);

  return { enabled, status, setOutput };
}

export default function Home() {
  const [schedule, setSchedule] = useState(null);
  const [now, setNow] = useState(0);
  const { enabled, status, setOutput } = useBusyBar(schedule);

  function startScenario(id) {
    const time = Date.now();
    setNow(time);
    setSchedule({ id, meetings: mockMeetings(id, time) });
  }

  useEffect(() => {
    startScenario("upcoming");
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, []);

  const display = schedule ? meetingDisplay(schedule.meetings, now) : null;
  const frame = display ? meetingFrame(display) : Array(height).fill(".".repeat(width));
  const caption = display?.meeting
    ? `${display.label}, ${display.countdown === "NOW" ? "starting now" : `starts at ${clock.format(display.meeting.start)}`}`
    : display?.label ?? "Preparing display";

  return (
    <main className="workspace">
      <header className="page-header">
        <div>
          <p className="eyebrow">BUSY BAR WIDGET</p>
          <h1>Meeting Bar</h1>
        </div>
        <div className="device-controls">
          <span className={`status ${status}`} role="status"><i aria-hidden="true" />{deviceStates[status]}</span>
          <button className="output" onClick={() => setOutput(!enabled)}>{enabled ? "Pause output" : "Connect BUSY Bar"}</button>
        </div>
      </header>

      <div className="panels">
        <section className="panel preview-panel" aria-labelledby="display-heading">
          <div className="panel-header">
            <h2 id="display-heading">Front display</h2>
            <span className="resolution">72 × 16 PX</span>
          </div>

          <div className="device"><div className="screen"><PixelDisplay frame={frame} label={caption} /></div></div>
          <div className="preview-caption">
            <span>{display?.meeting ? display.meeting.title : display?.label}</span>
            {display?.meeting && <time dateTime={new Date(display.meeting.start).toISOString()}>
              {display.tone === "now" ? "Starting now" : clock.format(display.meeting.start)}
            </time>}
          </div>

          <fieldset className="scenario-group">
            <legend>Try a demo state</legend>
            <div className="scenario-buttons">
              {scenarios.map(({ id, label }) => (
                <button key={id} aria-pressed={schedule?.id === id} onClick={() => startScenario(id)}>{label}</button>
              ))}
            </div>
          </fieldset>
        </section>

        <section className="panel calendar-panel" aria-labelledby="calendar-heading">
          <div className="panel-header">
            <h2 id="calendar-heading">Demo calendar</h2>
          </div>
          {schedule?.meetings.length > 0 ? (
            <ol className="meetings">
              {schedule.meetings.map((meeting) => (
                <li key={meeting.id} className={meeting.id === display?.meeting?.id ? "selected" : ""}>
                  <i aria-hidden="true" />
                  <span>{meeting.title}</span>
                  <time dateTime={new Date(meeting.start).toISOString()}>{clock.format(meeting.start)}</time>
                </li>
              ))}
            </ol>
          ) : <p className="no-meetings">No meetings on the demo calendar.</p>}
        </section>
      </div>
    </main>
  );
}
