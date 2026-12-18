import { type Drawing, checkX, checkY, gold, white, progress, lerp, smooth, easeOut, noise } from "./drawing";
const { PI, sin } = Math;
export function crew(draw: Drawing, t: number) {
  const { ctx, name, ink, shelf, card, tick, transform, fade, rect, oval, line, path, label, burst } = draw;
  function worker(x: number, y: number, job: number, w: number, t: number) {
    transform(
      x,
      y,
      () => {
        const black = "#261f19",
          vest = "#ff8c29",
          skin = "#ffd39a",
          boot = sin(t / 39) * w * 3;
        for (const k of [-1, 1]) {
          line(
            [
              [k * 2, -8],
              [k * 3 - boot * k, -2],
            ],
            "#7aa0bc",
            3.7,
          );
          rect(k * 3 - boot * k - 3, -3, 5.7, 3, black, 1);
        }
        rect(-5, -16, 10, 10, vest, 2, black, 0.8);
        rect(-5, -10, 10, 2, "#fff378");
        rect(-5, -23, 11, 9, skin, 3, black, 0.8);
        rect(-6, -27, 12, 7, "#ffbc17", 4, black, 0.7);
        rect(-6, -22, 15, 2.3, "#ffdc49", 1);
        rect(0, -27, 2, 5, "#fff18a");
        rect(2, -19, 1.5, 2, black);
        if (job === 0) {
          const j = sin(t / 16) * 1.8;
          rect(8, -16 + j, 6, 12, "#99afbb", 1, black);
          rect(6, -17 + j, 10, 3, gold);
          line(
            [
              [11, -5],
              [11, 2 + j],
            ],
            white,
            1.6,
          );
          line(
            [
              [1, -13],
              [7, -14 + j],
            ],
            skin,
            3,
          );
        }
        if (job === 1) {
          line(
            [
              [1, -12],
              [11, -9],
            ],
            skin,
            3,
          );
          line(
            [
              [8, -20],
              [15, -2],
            ],
            "#c99b78",
            2,
          );
          path(
            [
              [12, -5],
              [17, -7],
              [23, 0],
              [10, 0],
            ],
            gold,
          );
        }
        if (job === 2) {
          line(
            [
              [1, -13],
              [8, -17],
            ],
            skin,
            3,
          );
          line(
            [
              [8, -10],
              [8, -35],
            ],
            white,
            1.5,
          );
          path(
            [
              [9, -35],
              [24, -34 + 3 * sin(t / 60)],
              [19, -29],
              [25, -25 + 3 * sin(t / 60)],
              [9, -24],
            ],
            "#fc5a41",
          );
        }
      },
      1,
      1,
      w * 0.1 * sin(t / 35),
    );
  }

  const arrival = easeOut(progress(t, 0, 426)),
    demolish = progress(t, 509, 1430),
    haul = smooth(progress(t, 1470, 2280)),
    dump = progress(t, 2180, 2520),
    end = progress(t, 2430, 2740),
    vibration = sin(t / 13) * sin(demolish * PI);

  const x = lerp(240, 73, haul),
    y = lerp(181, shelf, haul * haul),
    cleared = smooth(progress(t, 1370, 1620));
  fade(1 - cleared, () => {
    rect(9, 116, 330, 70, "#2a2a2a", 8);
    fade(1 - progress(t, 391, 711), () => {
      card(true);
      tick();
    });
    rect(16, 180, 315, 2, "#f5b633", 1);
    for (let i = 0; i < 20; i++)
      line(
        [
          [18 + i * 16, 181],
          [23 + i * 16, 181],
        ],
        "#222",
        2,
      );
  });
  const letters = [...name];
  let dx = 18;
  for (const [i, ch] of letters.entries()) {
    const fall = progress(demolish, (i / letters.length) * 0.77, (i / letters.length) * 0.77 + 0.21),
      collect = smooth(progress(t, 1280 + i * 6, 1560 + i * 6)),
      letterX = lerp(dx + noise(i) * 21 * fall, x + noise(i) * 23 - 12, collect),
      letterY = lerp(157 + 21 * fall * fall - 10 * sin(fall * PI), y - 12 - noise(i) * 9, collect);
    transform(
      letterX,
      letterY + 34 * dump * dump,
      () => label(ch, 0, 0, 14, ink, 520),
      1 - 0.55 * collect,
      1 - 0.55 * collect,
      fall * (noise(i) - 0.5) * 3,
      1 - dump,
    );
    ctx.font = "520 14px system-ui";
    dx += ctx.measureText(ch).width;
  }
  for (let i = 0; i < 3; i++) {
    const descent = easeOut(progress(t, i * 61, 334 + i * 61)),
      station = i === 0 ? 14 + 164 * smooth(demolish) : i === 1 ? 32 + 173 * smooth(progress(t, 820, 1650)) : 273;
    const workerX = lerp(lerp(checkX, station, descent), x + 28 + i * 21, haul),
      workerY = lerp(checkY, i === 0 ? 154 + 25 * progress(t, 1280, 1500) + vibration * 2 : 181, descent) + y - 181;
    if (arrival < 1)
      line(
        [
          [checkX, checkY],
          [workerX, workerY - 23],
        ],
        "#ffd663",
        0.85,
      );
    const jump = progress(t, 2200 + i * 94, 2520 + i * 94);
    transform(
      workerX - 43 * jump,
      workerY - 25 * sin(PI * jump) + 26 * jump * jump,
      () => worker(0, 0, i, sin(PI * haul), t),
      1 - jump,
      1 - jump,
      -jump * PI,
      descent,
    );
  }
  if (demolish > 0 && demolish < 1) burst(25 + 164 * smooth(demolish), 156, (demolish * 8) % 1, 14, "#ffca59", 23);
  transform(
    x,
    y,
    () => {
      line(
        [
          [0, -10],
          [25, -14],
        ],
        "#d7e0ed",
        2,
      );
      path(
        [
          [-19, -15],
          [16, -15],
          [11, -6],
          [-13, -6],
        ],
        "#ff7b20",
        "#ffd369",
        1.5,
      );
      oval(-9, -3, 5, 5, "#222", "#8798aa", 2);
    },
    arrival,
    arrival,
    -1.45 * smooth(dump),
    1 - end,
  );
  for (let i = 0; i < 35; i++) {
    const descent = progress(t, 2250 + i * 4, 2700 + i);
    oval(
      66 + sin(i * 84) * descent * 76,
      shelf - 4 - 57 * descent * noise(i),
      descent * 16,
      descent * 11,
      "rgba(255,212,143," + (1 - descent) * 0.55 + ")",
    );
  }
}
