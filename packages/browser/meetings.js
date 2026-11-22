const minute = 60_000;

export function copyMeetings(meetings) {
  if (!Array.isArray(meetings)) throw new TypeError("Expected an array of meetings");
  return Array.from(meetings, (meeting, index) => {
    if (typeof meeting?.id !== "string" || !meeting.id.trim()
        || typeof meeting.title !== "string" || !meeting.title.trim()
        || !Number.isSafeInteger(meeting.start) || Math.abs(meeting.start) > 8.64e15) {
      throw new TypeError(`Meeting ${index} must have an id, a title, and a valid epoch-millisecond start`);
    }
    const { id, title, start, color } = meeting;
    if (color === undefined) return { id, title, start };
    if (typeof color !== "string" || color.length !== 7 || !/^#[0-9a-f]{6}$/i.test(color)) {
      throw new TypeError(`Meeting ${index} color must be a #RRGGBB hex string`);
    }
    return { id, title, start, color: color.toLowerCase() };
  });
}

export function meetingDisplay(meetings, now) {
  let starting;
  let upcoming;
  for (const meeting of meetings) {
    const remaining = meeting.start - now;
    if (remaining > 0 && (!upcoming || meeting.start < upcoming.start)) {
      upcoming = meeting;
    } else if (remaining <= 0 && remaining > -minute && (!starting || meeting.start > starting.start)) {
      starting = meeting;
    }
  }
  if (starting) return { tone: "now", countdown: "NOW", label: starting.title, meeting: starting };
  if (!upcoming) return { tone: "empty", countdown: "", label: "No meetings" };

  const seconds = Math.ceil((upcoming.start - now) / 1_000);
  const minutes = Math.ceil(seconds / 60);
  let countdown;
  if (seconds <= 120) {
    countdown = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  } else if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    countdown = hours < 100 ? `${hours}H ${String(minutes % 60).padStart(2, "0")}M` : `${Math.floor(hours / 24)}D`;
  } else {
    countdown = `${minutes} MIN`;
  }

  return { tone: seconds <= 300 ? "soon" : "upcoming", countdown, label: upcoming.title, meeting: upcoming };
}
