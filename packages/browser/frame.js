import { startingFont, timerFont, titleFont } from "./fonts.js";

export const width = 72;
export const height = 16;

const defaultPalette = {
  ".": "#000000",
  w: "#d7e1df",
  g: "#75edb3",
  a: "#ffbd62",
};

function textWidth(glyphs, gap) {
  return glyphs.reduce((sum, glyph) => sum + glyph.width, 0) + gap * Math.max(0, glyphs.length - 1);
}

function drawCentered(frame, glyphs, bottom, color, { gap = 1, rowHeight = 1 } = {}) {
  let x = Math.floor((width - textWidth(glyphs, gap)) / 2);
  for (const glyph of glyphs) {
    const y = bottom - glyph.rows.length * rowHeight;
    glyph.rows.forEach((row, rowIndex) => {
      for (let column = 0; column < row.length; column += 1) {
        if (row[column] !== "#") continue;
        for (let offset = 0; offset < rowHeight; offset += 1) {
          frame[y + rowIndex * rowHeight + offset][x + column] = color;
        }
      }
    });
    x += glyph.width + gap;
  }
}

function titleGlyphs(label) {
  const title = label.normalize("NFKD").replace(/\p{Mark}/gu, "").toUpperCase()
    .replace(/[’‘]/g, "'").replace(/[‐‑–—]/g, "-")
    .replace(/[^A-Z0-9.&/:' -]/g, " ").replace(/\s+/g, " ").trim() || "MEETING";
  const maxWidth = width - 2;
  const glyphs = [];
  let usedWidth = 0;
  for (const char of title) {
    const glyph = titleFont[char];
    usedWidth += glyph.width + (glyphs.length ? 1 : 0);
    if (usedWidth > maxWidth) {
      const ellipsis = titleFont["…"];
      while (glyphs.at(-1) === titleFont[" "] || textWidth([...glyphs, ellipsis], 1) > maxWidth) {
        glyphs.pop();
      }
      glyphs.push(ellipsis);
      break;
    }
    glyphs.push(glyph);
  }
  return glyphs;
}

function drawCountdown(frame, countdown, tone) {
  const font = tone === "now" ? startingFont : timerFont;
  const glyphs = Array.from(countdown, (char) => font[char]);
  const color = tone === "upcoming" ? "g" : "a";
  const gap = Math.min(5, Math.floor((width - 2 - textWidth(glyphs, 0)) / Math.max(1, glyphs.length - 1)));
  if (gap >= 1) {
    drawCentered(frame, glyphs, height, color, { gap });
  } else {
    // Extremely distant dates can have more digits than the large font can fit.
    drawCentered(frame, Array.from(countdown, (char) => titleFont[char]), height - 1, color);
  }
}

export function renderMeetingDisplay({ tone, countdown, label, meeting }) {
  const frame = Array.from({ length: height }, () => Array(width).fill("."));
  const palette = { ...defaultPalette, w: meeting?.color ?? defaultPalette.w };
  const title = titleGlyphs(label);
  if (tone === "empty") {
    drawCentered(frame, title, height - 2, "w", { rowHeight: 2 });
  } else {
    drawCentered(frame, title, 6, "w");
    drawCountdown(frame, countdown, tone);
  }
  return { frame: frame.map((row) => row.join("")), palette };
}

export function frameXpm({ frame, palette }) {
  const colors = Object.entries(palette).map(([symbol, hex]) => `${symbol} c ${hex}`);
  return ["! XPM2", `${width} ${height} ${colors.length} 1`, ...colors, ...frame].join("\n");
}
