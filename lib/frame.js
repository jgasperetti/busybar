export const width = 72;
export const height = 16;

export const palette = {
  ".": "#000000",
  w: "#d7e1df",
  g: "#75edb3",
  a: "#ffbd62",
};

// Each hexadecimal digit is one row of a three- or five-pixel glyph.
const small = {
  A: "25755", B: "65656", C: "34443", D: "65556", E: "74647",
  F: "74644", G: "34553", H: "55755", I: "72227", J: "11152",
  K: "55655", L: "44447", M: "57755", N: "57775", O: "25552",
  P: "65644", Q: "25573", R: "65655", S: "34216", T: "72222",
  U: "55557", V: "55552", W: "55775", X: "55255", Y: "55222",
  Z: "71247", 0: "25552", 1: "26227", 2: "25147", 3: "61216",
  4: "55711", 5: "74616", 6: "34652", 7: "71122", 8: "25252",
  9: "25316", "-": "00700", ".": "00002", " ": "00000",
};

const large = {
  0: "0E1111111111110E", 1: "040C04040404040E",
  2: "0E1101020408101F", 3: "1E0101060101110E",
  4: "02060A121F020202", 5: "1F10101E0101110E",
  6: "0608101E1111110E", 7: "1F01020408080808",
  8: "0E11110E1111110E", 9: "0E1111110F01020C",
  N: "1119191515131311", O: "0E1111111111110E",
  W: "1111111515151B11", H: "1111111F11111111",
  M: "111B1B1515111111", ":": "0000010000010000",
  " ": "0000000000000000",
};

function drawCentered(frame, text, y, color, size) {
  const big = size === "large";
  const normalWidth = big ? 5 : 3;
  const letters = Array.from(text, (char) => ({
    rows: big ? large[char].match(/../g) : [...small[char]],
    width: char === ":" ? 1 : normalWidth,
    scale: big && char !== ":" && char !== " " ? 2 : 1,
  }));
  const gap = big ? 2 : 1;
  const totalWidth = letters.reduce((sum, glyph) => sum + glyph.width * glyph.scale + gap, -gap);
  let x = Math.floor((width - totalWidth) / 2);

  for (const glyph of letters) {
    glyph.rows.forEach((row, rowIndex) => {
      const bits = Number.parseInt(row, 16);
      for (let column = 0; column < glyph.width; column += 1) {
        if (bits & (1 << (glyph.width - column - 1))) {
          frame[y + rowIndex].fill(color, x + column * glyph.scale, x + (column + 1) * glyph.scale);
        }
      }
    });
    x += glyph.width * glyph.scale + gap;
  }
}

export function meetingFrame({ tone, countdown, label }) {
  const frame = Array.from({ length: height }, () => Array(width).fill("."));
  let title = label.normalize("NFKD").replace(/\p{Mark}/gu, "").toUpperCase()
    .replace(/[^A-Z0-9. -]/g, " ").replace(/\s+/g, " ").trim() || "MEETING";
  if (title.length > 18) title = title.slice(0, 15).trimEnd() + "...";

  if (tone === "empty") {
    drawCentered(frame, title, 5, "w", "small");
    return frame.map((row) => row.join(""));
  }

  drawCentered(frame, title, 1, "w", "small");
  // Hour readouts use the compact font so the full value fits at desk distance.
  const largeReadout = !countdown.includes("H");
  drawCentered(frame, countdown, largeReadout ? 7 : 9, tone === "upcoming" ? "g" : "a", largeReadout ? "large" : "small");
  return frame.map((row) => row.join(""));
}

export function frameXpm(frame) {
  const colors = Object.entries(palette).map(([symbol, hex]) => `${symbol} c ${hex}`);
  return ["! XPM2", `${width} ${height} ${colors.length} 1`, ...colors, ...frame].join("\n");
}
