"use client";

import { useEffect, useRef, useState } from "react";
import { createMeetingBar, getMeetingBarPreview } from "@jgasperetti/busybar-browser";
import { mockMeetings, scenarios } from "../lib/demo-meetings.js";

const deviceStates = {
  connecting: "Looking for BUSY Bar",
  connected: "USB connected",
  "waiting-for-usb": "Waiting for USB",
  "display-in-use": "Device display in use",
  "device-error": "Draw failed",
  "permission-denied": "Allow local network access in Chrome",
  stopped: "Display output paused",
};

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function PixelDisplay({ frame, palette, width, height, label }) {
  const canvas = useRef(null);

  useEffect(() => {
    const context = canvas.current.getContext("2d");
    frame.forEach((row, y) => {
      Array.from(row).forEach((pixel, x) => {
        context.fillStyle = palette[pixel];
        context.fillRect(x, y, 1, 1);
      });
    });
  }, [frame, palette]);

  return <canvas ref={canvas} width={width} height={height} role="img" aria-label={label} />;
}

function useBusyBar(meetings) {
  const [status, setStatus] = useState("stopped");
  const controller = useRef(null);
  const userSelectedOutput = useRef(false);

  useEffect(() => {
    const bar = createMeetingBar();
    controller.current = bar;
    const unsubscribe = bar.subscribe(() => setStatus(bar.getStatus()));

    if (["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname)) {
      bar.start();
    } else {
      navigator.permissions?.query({ name: "local-network" }).then(({ state }) => {
        if (controller.current === bar && !userSelectedOutput.current && state === "granted") {
          bar.start();
        }
      }).catch(() => {});
    }

    return () => {
      controller.current = null;
      unsubscribe();
      void bar.dispose();
    };
  }, []);

  useEffect(() => {
    if (meetings) controller.current?.setMeetings(meetings);
  }, [meetings]);

  function toggleOutput() {
    const bar = controller.current;
    if (!bar) return;
    userSelectedOutput.current = true;
    if (["stopped", "permission-denied"].includes(bar.getStatus())) bar.start();
    else void bar.stop();
  }

  return { status, toggleOutput };
}

export default function Home() {
  const [schedule, setSchedule] = useState(null);
  const [now, setNow] = useState(0);
  const { status, toggleOutput } = useBusyBar(schedule?.meetings);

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

  const display = getMeetingBarPreview(schedule?.meetings ?? [], now);
  const caption = display.meeting
    ? `${display.label}, ${display.countdown === "NOW" ? "starting now" : `${display.countdown} remaining`}`
    : display.label;
  const canConnect = status === "stopped" || status === "permission-denied";

  return (
    <main className="workspace">
      <header className="page-header">
        <div>
          <p className="eyebrow">BUSY BAR WIDGET</p>
          <h1>Meeting Bar</h1>
        </div>
        <div className="device-controls">
          <span className={`status ${status}`} role="status"><i aria-hidden="true" />{deviceStates[status]}</span>
          <button className="output" onClick={toggleOutput}>{canConnect ? "Connect BUSY Bar" : "Pause output"}</button>
        </div>
      </header>

      <div className="panels">
        <section className="panel preview-panel" aria-labelledby="display-heading">
          <div className="panel-header">
            <h2 id="display-heading">Front display</h2>
            <span className="resolution">72 × 16 PX</span>
          </div>

          <div className="device"><div className="screen"><PixelDisplay frame={display.frame} palette={display.palette} width={display.width} height={display.height} label={caption} /></div></div>
          <div className="preview-caption">
            <span>{display.meeting ? display.meeting.title : display.label}</span>
            {display.meeting && <time dateTime={new Date(display.meeting.start).toISOString()}>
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
                <li key={meeting.id} className={meeting.id === display.meeting?.id ? "selected" : ""}>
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
