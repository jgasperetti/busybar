const second = 1_000;

export function nextClockSecond(now = Date.now()) {
  return (Math.floor(now / second) + 1) * second;
}
