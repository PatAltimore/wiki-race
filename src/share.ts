import type { RoundResult } from "./game/match";

export interface ShareLine {
  name: string;
  total: number;
  results: RoundResult[];
}

export interface ShareData {
  heading: string;
  subtitle: string;
  lines: ShareLine[];
  link?: string;
}

/** Colour for a round by points: fast finds are green, misses red. */
export function tierOf(r: RoundResult): "great" | "good" | "slow" | "miss" {
  if (!r.found || r.points === 0) return "miss";
  if (r.points >= 700) return "great";
  if (r.points >= 300) return "good";
  return "slow";
}

const EMOJI = { great: "🟩", good: "🟨", slow: "🟧", miss: "🟥" } as const;
const COLOR = { great: "#4ade80", good: "#facc15", slow: "#fb923c", miss: "#f87171" } as const;

export function resultEmojis(results: RoundResult[]): string {
  return results.map((r) => EMOJI[tierOf(r)]).join("");
}

export function shareText(d: ShareData): string {
  const rows = d.lines.map((l) => `${l.name}: ${l.total} ${resultEmojis(l.results)}`);
  return [`${d.heading} · ${d.subtitle}`, ...rows, ...(d.link ? [d.link] : [])].join("\n");
}

/** Draw a simple 1080-wide result card. Browser only. */
export function drawCard(d: ShareData): HTMLCanvasElement {
  const W = 1080;
  const rowH = 220;
  const H = 300 + d.lines.length * rowH + 80;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, W, H);
  g.strokeStyle = "#a7d7f9";
  g.lineWidth = 8;
  g.strokeRect(4, 4, W - 8, H - 8);
  g.fillStyle = "#eaf3ff";
  g.fillRect(8, 8, W - 16, 290);

  g.fillStyle = "#000000";
  g.font = "96px Georgia, serif";
  g.fillText(d.heading, 64, 150);
  g.fillStyle = "#54595d";
  g.font = "48px system-ui, sans-serif";
  g.fillText(d.subtitle, 64, 230);

  d.lines.forEach((l, i) => {
    const y = 300 + i * rowH;
    g.fillStyle = "#202122";
    g.font = "bold 56px system-ui, sans-serif";
    g.fillText(l.name.slice(0, 18), 64, y + 60);
    g.fillStyle = "#3366cc";
    g.textAlign = "right";
    g.fillText(String(l.total), W - 64, y + 60);
    g.textAlign = "left";
    const size = 120;
    const gap = 24;
    l.results.forEach((r, j) => {
      g.fillStyle = COLOR[tierOf(r)];
      g.beginPath();
      g.roundRect(64 + j * (size + gap), y + 90, size, size, 20);
      g.fill();
    });
  });

  g.fillStyle = "#54595d";
  g.font = "36px system-ui, sans-serif";
  g.fillText("Wiki Race · wikipedia image game", 64, H - 36);
  return c;
}
