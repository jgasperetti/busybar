"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createMeetingBar, getMeetingBarPreview, nextClockSecond } from "@jgasperetti/busybar-browser";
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
const pressClock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });

function PixelDisplay({ frame, palette, width, height, label }) {
  const canvas = useRef(null);

  useLayoutEffect(() => {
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

function isTitleColor(value) {
  return value.length === 7 && /^#[0-9a-f]{6}$/i.test(value);
}

function MeetingEditor({ title, fallbackTitle, color, onEdit }) {
  const [hex, setHex] = useState(color);
  const validHex = isTitleColor(hex);

  function updateColor(value) {
    setHex(value);
    if (isTitleColor(value)) {
      onEdit({ color: value.toLowerCase() });
    }
  }

  return (
    <div className="meeting-editor">
      <label>
        Meeting title
        <input type="text" value={title} placeholder={fallbackTitle} onChange={(event) => onEdit({ title: event.target.value })} />
      </label>
      <div className="color-field">
        <label htmlFor="meeting-color">Title color</label>
        <div className="color-inputs">
          <input type="color" aria-label="Pick title color" value={color} onChange={(event) => updateColor(event.target.value)} />
          <input
            id="meeting-color"
            type="text"
            value={hex}
            onChange={(event) => updateColor(event.target.value)}
            spellCheck={false}
            aria-invalid={!validHex}
            aria-describedby={validHex ? undefined : "meeting-color-error"}
          />
        </div>
        {!validHex && <span className="field-error" id="meeting-color-error">Use #RRGGBB.</span>}
      </div>
    </div>
  );
}

function useBusyBar(meetings) {
  const [status, setStatus] = useState("stopped");
  const [buttonActivity, setButtonActivity] = useState({ count: 0, lastPress: null });
  const controller = useRef(null);
  const userSelectedOutput = useRef(false);

  useEffect(() => {
    const bar = createMeetingBar();
    controller.current = bar;
    const unsubscribe = bar.subscribe(() => setStatus(bar.getStatus()));
    const unsubscribeButton = bar.onButtonPress(({ receivedAt }) => {
      setButtonActivity(({ count }) => ({ count: count + 1, lastPress: receivedAt }));
    });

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
      unsubscribeButton();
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

  return { status, toggleOutput, buttonActivity };
}

export default function Home() {
  const [schedule, setSchedule] = useState(null);
  const [edits, setEdits] = useState({});
  const [now, setNow] = useState(0);
  const meetings = useMemo(() => (schedule?.meetings ?? []).map((meeting) => {
    const edit = edits[meeting.id];
    return {
      ...meeting,
      title: edit?.title?.trim() || meeting.title,
      color: edit?.color ?? meeting.color,
    };
  }), [schedule, edits]);
  const { status, toggleOutput, buttonActivity } = useBusyBar(meetings);

  function startScenario(id) {
    const time = Date.now();
    setNow(time);
    setSchedule({ id, meetings: mockMeetings(id, time) });
  }

  useEffect(() => {
    startScenario("upcoming");
    let timer;
    function tick() {
      clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      timer = setTimeout(tick, nextClockSecond(time) - time);
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pageshow", tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pageshow", tick);
    };
  }, []);

  const display = getMeetingBarPreview(meetings, now);
  const activeMeeting = schedule?.meetings.find((meeting) => meeting.id === display.meeting?.id);
  const activeEdit = activeMeeting && edits[activeMeeting.id];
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

          {activeMeeting && <MeetingEditor
            key={activeMeeting.id}
            title={activeEdit?.title ?? activeMeeting.title}
            fallbackTitle={activeMeeting.title}
            color={display.palette.w}
            onEdit={(edit) => setEdits((previous) => ({
              ...previous,
              [activeMeeting.id]: { ...previous[activeMeeting.id], ...edit },
            }))}
          />}

          <fieldset className="scenario-group">
            <legend>Try a demo state</legend>
            <div className="scenario-buttons">
              {scenarios.map(({ id, label }) => (
                <button key={id} aria-pressed={schedule?.id === id} onClick={() => startScenario(id)}>{label}</button>
              ))}
            </div>
          </fieldset>
        </section>

        <aside className="sidebar">
          <section className="panel calendar-panel" aria-labelledby="calendar-heading">
            <div className="panel-header">
              <h2 id="calendar-heading">Demo calendar</h2>
            </div>
            {meetings.length > 0 ? (
              <ol className="meetings">
                {meetings.map((meeting) => (
                  <li key={meeting.id} className={meeting.id === display.meeting?.id ? "selected" : ""}>
                    <i aria-hidden="true" style={meeting.color ? { backgroundColor: meeting.color } : undefined} />
                    <span>{meeting.title}</span>
                    <time dateTime={new Date(meeting.start).toISOString()}>{clock.format(meeting.start)}</time>
                  </li>
                ))}
              </ol>
            ) : <p className="no-meetings">No meetings on the demo calendar.</p>}
          </section>

          <section className="panel button-panel" aria-labelledby="button-heading">
            <h2 id="button-heading">Top button</h2>
            <div className="button-activity" aria-live="polite" aria-atomic="true">
              {buttonActivity.lastPress === null ? (
                <p>Press Start/Pause on the Bar.</p>
              ) : (
                <>
                  <span>{buttonActivity.count} {buttonActivity.count === 1 ? "press" : "presses"}</span>
                  <time dateTime={new Date(buttonActivity.lastPress).toISOString()}>
                    {pressClock.format(buttonActivity.lastPress)}
                  </time>
                </>
              )}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
