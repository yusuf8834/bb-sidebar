import {
  type Drawing,
  TAU,
  width,
  center,
  rowY,
  checkX,
  checkY,
  mint,
  gold,
  white,
  clamp,
  progress,
  lerp,
  smooth,
  easeOut,
  back,
} from "./drawing";
const { PI, sin, cos, abs } = Math;
export function tube(draw: Drawing, t: number) {
  const { ctx, shelf, card, transform, fade, rect, oval, glow, check, burst } = draw;

  const compress = smooth(progress(t, 0, 480)),
    travel = progress(t, 580, 1200),
    land = progress(t, 1140, 1500),
    distance = smooth(travel);

  const position = (fraction: number) => [
    lerp(center, 26, Math.min(1, fraction * 2.3) ** 0.8) + 4 * sin(fraction * TAU),
    lerp(rowY, shelf, fraction * fraction),
  ];
  const [x, y] = position(distance);
  if (travel > 0)
    for (let i = 26; i > 0; i--) {
      const [xx, yy] = position(clamp(distance - i * 0.013));
      oval(
        xx,
        yy,
        11 - i * 0.36,
        11 - i * 0.36,
        "#4ffcb4" +
          Math.floor(26 * (1 - i / 27) * (1 - land))
            .toString(16)
            .padStart(2, "0"),
      );
    }
  const w = lerp(330, 29, compress) - 6 * sin(distance * PI),
    h = lerp(70, 24, compress) + 15 * sin(distance * PI);
  transform(
    x,
    y,
    () => {
      glow(0, 0, 37, "#1fda9c", compress * 0.45);
      rect(-w / 2, -h / 2, w, h, "#2a2a2a", 8 + compress * 6);
      ctx.clip();
      fade(compress, () => rect(-w / 2, -h / 2, w, h, mint));
      transform(-center, -rowY, () => card(), 1 - compress, 1, 0, 1 - compress);
      check(
        144 * (1 - compress),
        -20 * (1 - compress),
        1 + 0.25 * sin(compress * PI),
        compress > 0.54 ? "#144737" : mint,
      );
    },
    1 - land,
    1 - land,
    Math.sin(travel * PI * 2) * -0.42,
  );
  burst(26, shelf, land, 14, mint, 28);
}

export function rubberStamp(draw: Drawing, t: number) {
  const { ctx, shelf, card, target, transform, fade, rect, oval, check, burst, stamp } = draw;

  const windup = progress(t, 0, 440),
    impact = progress(t, 440, 820),
    drop = progress(t, 1140, 1700),
    recoil = sin(impact * PI * 5) * (1 - impact),
    top = rowY - 120;

  if (drop > 0) fade(1 - progress(t, 1700, 1960), () => rect(9, shelf - 3, 330, 6, "#070707", 3));
  ctx.save();
  rect(0, top, width, shelf - top, null);
  ctx.clip();
  transform(
    center,
    rowY + (shelf - rowY + 42) * drop * drop + recoil * 3,
    () => {
      transform(-center, -rowY, () => {
        target();
        if (impact > 0) {
          rect(9, 116, 330, 70, "#f9ebce", 6);
          fade(0.26, () => card());
        }
      });
      if (impact > 0) {
        stamp(51, 1, 1, -0.145, "#bd795444");
        stamp(48, 0, 1, -0.145, "#c03925");
        check(-113, 1, 2.2, "#be422b");
      }
    },
    1 - 0.35 * drop,
    1 - 0.32 * drop,
    -0.05 * smooth(impact) + 0.055 * drop,
  );
  ctx.restore();
  if (!impact) {
    const lift = easeOut(progress(windup, 0, 0.59)),
      scale = 1 + 4 * lift - 3 * progress(windup, 0.59, 1) ** 2;
    transform(
      lerp(checkX, 223, lift),
      lerp(checkY, 150, lift) - 45 * sin(windup * PI),
      () => {
        oval(0, 0, 10, 10, "#cb4833", white, 0.5);
        check(0, 0, 1, white);
      },
      scale,
      scale,
      -lift * 0.15,
      windup ? 1 : 0,
    );
  }
  burst(222, 151, impact, 28, "#ff8966", 71);
}

export function origamiCrane(draw: Drawing, t: number) {
  const { ctx, shelf, card, tick, transform, fade, rect, oval, path, star, check, burst } = draw;
  function crane(x: number, y: number, s: number, flap: number, angle: number, open = 1) {
    transform(
      x,
      y,
      () => {
        path(
          [
            [23, 3],
            [13, -36 + flap * 9],
            [2, -54 + flap * 17],
            [-15, 8],
          ],
          "#5ea2c3",
        );
        path(
          [
            [34, 5],
            [71, -14],
            [20, 18],
            [-19, 11],
          ],
          "#79b5d3",
        );
        path(
          [
            [0, 9],
            [-40, -22],
            [-51, -23],
            [-64, -11],
            [-44, -16],
            [-30, 8],
          ],
          "#fff8dc",
        );
        path(
          [
            [-44, -16],
            [-21, 15],
            [2, 12],
          ],
          "#94c8dc",
        );
        path(
          [
            [-31, 7],
            [-12, -5],
            [34, 5],
            [14, 19],
            [-17, 17],
          ],
          "#edfcff",
        );
        path(
          [
            [-17, 17],
            [-12, -5],
            [14, 19],
          ],
          "#afdfee",
        );
        const tip = -62 + flap * 108;
        path(
          [
            [-19, 6],
            [22, tip],
            [17, 14],
          ],
          flap > 0.58 ? "#b8dff6" : "#fffef5",
        );
        path(
          [
            [22, tip],
            [38, tip * 0.7],
            [17, 14],
          ],
          "#80b6d7",
        );
        path(
          [
            [-19, 6],
            [22, tip],
            [-3, 5],
          ],
          "#d6effc",
        );
        oval(-48, -19, 1.35, 1.35, "#23415b");
      },
      s,
      s * open,
      angle,
    );
  }

  const fold = smooth(progress(t, 0, 760)),
    flight = progress(t, 690, 1840),
    distance = smooth(flight),
    land = progress(t, 1750, 2180),
    x = center - 26 * sin(distance * PI) + 52 * sin(distance * TAU) - 56 * distance,
    y = rowY + (shelf - rowY - 8) * distance + 10 * sin(flight * PI) - 9 * sin(flight * PI * 4);

  if (fold < 1)
    transform(
      center,
      rowY,
      () => {
        const w = 165 - 116 * fold,
          h = 35 - 21 * fold;
        rect(-w, -h, 2 * w, 2 * h, "#292929", 6);
        ctx.clip();
        transform(
          -174,
          -151,
          () => {
            card();
            tick();
          },
          1,
          1,
          0,
          1 - fold,
        );
        for (let i = 0; i < 6; i++) {
          const crease = progress(fold, i * 0.082, 0.42 + i * 0.082),
            left = -w + (i * w) / 3;
          path(
            [
              [left, -h],
              [left + (w * crease) / 3, -h],
              [left, h],
            ],
            i % 2 ? "#80b8d4" : "#dbedf6",
          );
          path(
            [
              [left + w / 3, h],
              [left + w / 3, -h],
              [left + (w / 3) * (1 - crease), h],
            ],
            i % 2 ? "#cde9f5" : "#fffef8",
          );
        }
      },
      1,
      1,
      -fold * 0.11,
      1 - progress(fold, 0.8, 1),
    );
  if (fold > 0.25) {
    fade(1 - progress(t, 600, 1020), () => {
      oval(checkX, checkY, 10, 10, "#b04237", gold);
      check(checkX, checkY, 0.9, gold);
    });
    for (let i = 0; i < 14; i++) {
      const f = clamp(flight - i * 0.023);
      star(
        center - 26 * sin(smooth(f) * PI) + 52 * sin(smooth(f) * TAU) - 56 * smooth(f),
        rowY + (shelf - rowY - 8) * smooth(f) + 10 * sin(f * PI) + 15 * sin(i),
        2.6 * sin(PI * f) * abs(cos(i + t / 132)),
        "#b6eaff",
      );
    }
    crane(
      x,
      y,
      0.85 * back(progress(fold, 0.28, 1)) * (1 - 0.53 * distance),
      0.5 - 0.5 * cos(flight * PI * 4),
      -0.12 + 0.43 * sin(flight * TAU),
      1 - smooth(land),
    );
  }
  burst(118, shelf, land, 12, "#d3faff", 27);
}
