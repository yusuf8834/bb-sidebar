import {
  type Drawing,
  width,
  rowY,
  checkX,
  checkY,
  mint,
  white,
  clamp,
  progress,
  lerp,
  smooth,
  easeOut,
  noise,
} from "./drawing";
const { PI, sin, cos } = Math;
export function singularity(draw: Drawing, t: number, sheet: HTMLCanvasElement, height: number, offset: number) {
  const { ctx, paint, shelf, target, transform, fade, rect, oval, line, glow, check, burst } = draw;

  const grow = easeOut(progress(t, 0, 645)),
    pull = progress(t, 413, 1380),
    collapse = progress(t, 1370, 1620),
    burstTime = progress(t, 1610, 2120),
    land = progress(t, 1880, 2250),
    scale = grow * (1 - smooth(collapse)),
    holeX = lerp(checkX, 184, grow),
    holeY = lerp(checkY, Math.min(193, height - offset - 75), grow);

  fade(0.91 * grow * (1 - smooth(burstTime)), () => rect(0, -height, width, height * 3, "#060519"));
  glow(holeX, holeY, 220, "#5939fa", 0.62 * scale);
  glow(holeX, holeY, 116, "#f46ed4", 0.76 * scale);
  for (let i = 0; i < 215; i++) {
    const radius = 20 + noise(i) * 290,
      angle = i * 4.13 + ((105 / (radius + 1)) * t) / 400;
    const distance = radius * (1 - 0.69 * pull) + 380 * burstTime;
    const x = holeX + distance * cos(angle),
      y = holeY + distance * sin(angle);
    transform(
      x,
      y,
      () =>
        line(
          [
            [0, 0],
            [burstTime > 0 ? burstTime * 44 : noise(i + 38) * 11, 0],
          ],
          i % 3 ? "#cac3ff" : "#ffa960",
          0.4 + noise(i + 780),
        ),
      1,
      1,
      angle + (burstTime ? 0 : 1.58),
      grow * (1 - burstTime) * (0.35 + noise(i + 52) * 0.64),
    );
  }
  function ring(front: boolean) {
    transform(
      holeX,
      holeY,
      () => {
        ctx.globalCompositeOperation = "lighter";
        for (let i = 0; i < 205; i++) {
          const radius = 51 + noise(i) ** 2 * 98,
            angle = i * 7 + t * 0.003 * (165 / radius),
            height = radius * 0.235;
          const foreground = sin(angle) > 0;
          if (foreground !== front) continue;
          ctx.beginPath();
          ctx.ellipse(0, 0, radius, height, 0, angle, angle + 0.2 + noise(i + 512) * 1.4);
          paint(
            null,
            i % 3 ? ["#ff692c73", "#fa245747", "#ffb95c85"][i % 3] : "#8662ef66",
            noise(i + 131) * 1.65 + 0.38,
          );
        }
      },
      scale,
      scale,
      -0.28 + pull * 0.08,
    );
  }
  ring(false);
  if (pull === 0) target();
  else if (pull < 1) {
    for (let i = 0; i < 174; i++) {
      const f = clamp(pull * 1.73 - ((173 - i) / 173) * 0.73),
        angle = -1.66 + f * f * 7.9,
        dist = 85 * (1 - f ** 2),
        x = lerp(2 * i + 1, holeX + dist * cos(angle), easeOut(f)),
        y = lerp(rowY, holeY + dist * sin(angle), easeOut(f));
      transform(
        x,
        y,
        () => ctx.drawImage(sheet, 6 * i, 0, 6, 210, -1.25, -35, 2.55, 70),
        1 + f * 6,
        1 - f,
        -f * f * 7.9,
        1 - f ** 5,
      );
    }
  }
  transform(
    holeX,
    holeY,
    () => {
      glow(0, 0, 81, "#ff8e4f");
      ctx.shadowColor = "#ff9c48";
      ctx.shadowBlur = 28;
      oval(0, 0, 46, 46, "#03010b", "#fff8df", 2.2);
      ctx.shadowBlur = 0;
      oval(0, 0, 42, 42, null, "#bf4a68", 1.5);
      oval(0, -6, 38, 32, "#05030b");
      oval(0, 1, 48, 49, null, "#ffb987", 0.6);
    },
    scale,
    scale,
  );
  ring(true);
  const pulse = sin(burstTime * PI);
  if (pulse > 0) {
    glow(holeX, holeY, 154, "#ffdeb3", pulse);
    glow(holeX, holeY, 88, "#fffdee", pulse);
    oval(
      holeX,
      holeY,
      260 * easeOut(burstTime),
      260 * easeOut(burstTime),
      null,
      "rgba(188,150,255," + (1 - burstTime) + ")",
      3 * (1 - burstTime),
    );
    burst(holeX, holeY, burstTime, 57, "#fff5cc", 165);
    const f = smooth(progress(burstTime, 0.18, 0.92));
    transform(
      lerp(holeX, 57, f),
      lerp(holeY, shelf, f),
      () => {
        glow(0, 0, 31, "#68f9c6");
        check(0, 0, 1.8, white);
      },
      pulse,
      pulse,
    );
  }
  burst(52, shelf, land, 27, mint, 55);
}
