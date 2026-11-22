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

