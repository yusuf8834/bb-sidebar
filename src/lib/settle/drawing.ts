// Each illustration uses the same 348-unit artboard, anchored at the clicked row.
// Seeded noise keeps particles on the same trajectories across animation frames.
export const width = 348,
  center = width / 2,
  rowY = 151,
  checkX = 318,
  checkY = 131,
  TAU = Math.PI * 2;
export const mint = "#73edbd",
  gold = "#ffd56b",
  white = "#fffef6";
export const clamp = (x: number) => Math.min(1, Math.max(0, x)),
  progress = (x: number, a: number, b: number) => clamp((x - a) / (b - a)),
  lerp = (a: number, b: number, p: number) => a + (b - a) * p,
  smooth = (x: number) => x * x * (3 - 2 * x),
  easeOut = (x: number) => 1 - (1 - x) ** 3,
  back = (x: number) => 1 + 2.65 * (x - 1) ** 3 + 1.65 * (x - 1) ** 2,
  noise = (i: number) => {
    const n = Math.sin(i * 123.21 + 6) * 42351;
    return n - Math.floor(n);
  };

type Fill = string | CanvasGradient | null;
type Point = [number, number] | [number, number, number, number] | [number, number, number, number, number, number];
const { sin, cos, abs, PI } = Math;

export type Drawing = ReturnType<typeof drawing>;
export function drawing(ctx: CanvasRenderingContext2D, title: string, project: string, branch: string, shelf: number) {
  const ink = "#eee";
  function transform(x: number, y: number, f: () => void, s = 1, h = s, a = 0, o = 1) {
    if (o <= 0 || !s || !h) return;
    ctx.save();
    ctx.globalAlpha *= clamp(o);
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.scale(s, h);
    f();
    ctx.restore();
  }
  function fade(o: number, f: () => void) {
    transform(0, 0, f, 1, 1, 0, o);
  }
  function paint(b: Fill, l?: Fill, w = 1) {
    if (b) {
      ctx.fillStyle = b;
      ctx.fill();
    }
    if (l) {
      ctx.strokeStyle = l;
      ctx.lineWidth = w;
      ctx.stroke();
    }
  }
  function rect(x: number, y: number, w: number, h: number, b: Fill, R = 0, l?: Fill, d?: number) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, R);
    paint(b, l, d);
  }
  function oval(x: number, y: number, w: number, h: number, b: Fill, l?: Fill, d?: number, a = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, abs(w), abs(h), a, 0, TAU);
    paint(b, l, d);
  }
  function path(p: Point[], b: Fill, l?: Fill, d?: number) {
    ctx.beginPath();
    ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length; i++) {
      const v = p[i];
      if (v.length === 2) ctx.lineTo(...v);
      else if (v.length === 4) ctx.quadraticCurveTo(...v);
      else ctx.bezierCurveTo(...v);
    }
    if (b) ctx.closePath();
    paint(b, l, d);
  }
  function line(p: Point[], l: Fill, d?: number) {
    path(p, null, l, d);
  }
  function label(
    t: string,
    x: number,
    y: number,
    size: number,
    b = ink,
    weight = 500,
    font = '-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
    align: CanvasTextAlign = "left",
  ) {
    ctx.fillStyle = b;
    ctx.font = weight + " " + size + "px " + font;
    ctx.textAlign = align;
    ctx.fillText(t, x, y);
  }
  function glow(x: number, y: number, R: number, b: string, a = 1) {
    fade(a, () => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, R);
      g.addColorStop(0, b);
      g.addColorStop(1, b.slice(0, 7) + "00");
      rect(x - R, y - R, 2 * R, 2 * R, g);
    });
  }
  function star(x: number, y: number, s: number, b = white) {
    transform(
      x,
      y,
      () =>
        path(
          [
            [0, -1],
            [0.13, -0.1, 1, 0],
            [0.13, 0.1, 0, 1],
            [-0.13, 0.1, -1, 0],
            [-0.13, -0.1, 0, -1],
          ],
          b,
        ),
      s,
    );
  }
  function check(x: number, y: number, s = 1, b = mint) {
    transform(
      x,
      y,
      () => {
        line(
          [
            [-5, 0],
            [-1, 4],
            [6, -4],
          ],
          b,
          2,
        );
      },
      s,
    );
  }
  function burst(x: number, y: number, t: number, n = 18, b = gold, D = 44) {
    if (t <= 0 || t >= 1) return;
    for (let i = 0; i < n; i++) {
      const a = i * 2.4,
        d = D * (0.35 + noise(i)) * (0.12 + 0.88 * easeOut(t));
      transform(
        x + d * cos(a),
        y + d * sin(a) + 20 * t * t,
        () =>
          i % 3
            ? line(
                [
                  [0, 0],
                  [2 + noise(i + 234) * 7, 0],
                ],
                b,
                1.7,
              )
            : star(0, 0, 5, b),
        1 - t,
        1 - t,
        a,
      );
    }
  }
  function stamp(x: number, y: number, s: number, angle: number, b: string, word = "SETTLED") {
    transform(
      x,
      y,
      () => {
        rect(-62, -18, 124, 36, null, 4, b, 2.6);
        rect(-58, -14, 116, 28, null, 2, b, 1);
        label(word, 0, 8, 23, b, 900, "monospace", "center");
        for (let i = 0; i < 115; i++)
          rect(noise(i) * 114 - 57, noise(i + 152) * 32 - 16, noise(i + 58) * 2, 0.7, "#ffffef8a");
      },
      s,
      s,
      angle,
    );
  }

  // Limit the work for very long thread titles and keep the check clear.
  function fit(value: string, maxWidth: number) {
    const chars = Array.from(value.slice(0, 120));
    if (ctx.measureText(value.slice(0, 121)).width <= maxWidth && value.length <= 120) return value;
    while (chars.length && ctx.measureText(chars.join("") + "…").width > maxWidth) chars.pop();
    return chars.join("") + "…";
  }
  ctx.font = "520 14px system-ui";
  const name = fit(title, 267);
  ctx.font = "500 11px system-ui";
  const projectLabel = fit(project, 220);
  ctx.font = "500 11px monospace";
  const branchLabel = fit(branch, 240);
  function card(skipTitle = false) {
    label(projectLabel, 18, 135, 11, mint);
    if (!skipTitle) label(name, 18, 157, 14, ink, 520, "system-ui");
    label(branchLabel, 18, 177, 11, "#bbb", 500, "monospace");
  }
  function tick() {
    check(checkX, checkY);
  }
  function target() {
    rect(9, 116, 330, 70, "#2a2a2a", 8);
    card();
    tick();
  }
  return {
    ctx,
    paint,
    name,
    ink,
    shelf,
    card,
    tick,
    target,
    transform,
    fade,
    rect,
    oval,
    line,
    path,
    label,
    glow,
    star,
    check,
    burst,
    stamp,
  };
}
