const minute = 60_000;

export const scenarios = [
  { id: "upcoming", label: "Upcoming", lead: 8 * minute },
  { id: "soon", label: "Final 2 minutes", lead: 2 * minute },
  { id: "now", label: "Starting now", lead: 0 },
  { id: "empty", label: "No meetings" },
];

export function mockMeetings(id, now) {
  const scenario = scenarios.find((item) => item.id === id);
  if (!scenario || scenario.lead === undefined) return [];

  const start = Math.floor(now / 1_000) * 1_000 + scenario.lead;
  return [
    { id: "design", title: "Design sync", start },
    { id: "planning", title: "Sprint planning", start: start + 52 * minute },
    { id: "review", title: "Weekly review", start: start + 136 * minute },
  ];
}

export function meetingDisplay(meetings, now) {
  const starting = meetings
    .filter(({ start }) => start <= now && now - start < minute)
    .sort((a, b) => b.start - a.start)[0];
  const upcoming = meetings
    .filter(({ start }) => start > now)
    .sort((a, b) => a.start - b.start)[0];
  const meeting = starting ?? upcoming;

  if (!meeting) return { tone: "empty", countdown: "", label: "No meetings" };
  if (starting) return { tone: "now", countdown: "NOW", label: meeting.title, meeting };

  const seconds = Math.ceil((meeting.start - now) / 1_000);
  let countdown;
  const minutes = Math.ceil(seconds / 60);
  if (seconds <= 120) {
    countdown = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  } else if (minutes >= 60) {
    countdown = `${Math.floor(minutes / 60)}H ${String(minutes % 60).padStart(2, "0")}M`;
  } else {
    countdown = `${minutes} MIN`;
  }

  return { tone: seconds <= 300 ? "soon" : "upcoming", countdown, label: meeting.title, meeting };
}
