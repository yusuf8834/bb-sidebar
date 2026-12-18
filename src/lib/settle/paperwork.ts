import {
  type Drawing,
  TAU,
  width,
  center,
  rowY,
  checkX,
  checkY,
  gold,
  white,
  progress,
  lerp,
  smooth,
  easeOut,
  back,
  noise,
} from "./drawing";
const { PI, sin, cos } = Math;
export function paperwork(draw: Drawing, t: number, height: number, start: number) {
  const { ctx, name, target, transform, fade, rect, oval, line, path, label, glow, star, burst, stamp } = draw;
  function cabinet(x: number, y: number, s: number, o: number) {
    transform(
      x,
      y,
      () => {
        const g = ctx.createLinearGradient(-74, 0, 74, 0);
        ["#a2491f", "#f8cd73", "#fff0a9", "#c57431", "#ffe897", "#b16828"].forEach((b, i) => g.addColorStop(i / 5, b));
        for (const i of [-1, 1]) {
          rect(i * 61 - 6, 27, 12, 13, g, 3);
          oval(61 * i, -34, 5, 7, g);
        }
        rect(-72, -32, 144, 66, "#552918", 4, g, 3);
        for (const i of [-1, 1]) {
          rect(i * 62 - 6, -30, 12, 60, g, 3);
          for (let k = -1; k <= 1; k++)
            line(
              [
                [i * 62 + k * 3, -23],
                [i * 62 + k * 3, 23],
              ],
              "#a96526",
              0.8,
            );
        }
        rect(-76, -34, 152, 7, g, 3);
        rect(-76, 28, 152, 7, g, 2);
        rect(-53, 4, 106, 22, "#8c421f", 2, g, 1.5);
        rect(-18, 8, 36, 12, g, 2);
        rect(-13, 11, 26, 6, "#4c271a", 1);
        rect(-53, -25, 106, 26, "#211328", 2);
        path(
          [
            [-53, -24],
            [53, -24],
            [63, -23 + o * 29],
            [-63, -23 + o * 29],
          ],
          "#492021",
          gold,
        );
        for (let i = 0; i < 3; i++) {
          rect(-48 - i, -23 + o * (5 + i * 5), 96 + i * 2, 5, ["#e98955", "#f7ce77", "#ffefd1"][i], 2);
        }
        transform(0, 26 * o, () => {
          rect(-53 - 9 * o, -25, 106 + 18 * o, 26, "#924923", 3, g, 2);
          rect(-36, -21, 72, 18, g, 1);
          label("S E T T L E D", 0, -8.5, 10, "#6e341b", 900, "serif", "center");
        });
      },
      s,
    );
  }
  function angel(x: number, y: number, s: number, t: number, arm: number) {
    transform(
      x,
      y,
      () => {
        for (const d of [-1, 1]) {
          line(
            [
              [d * 12, -10],
              [d * 16, -300],
            ],
            "#efdaaa99",
            1,
          );
          transform(
            d * 10,
            1,
            () => {
              for (let i = 0; i < 5; i++)
                oval(15, -10 + i * 5, 23 - i * 2.7, 5, "#fff6e2", "#d5b99d", 0.8, -0.67 + i * 0.16);
            },
            d,
            1,
            d * 0.15 * sin(t / 81),
          );
        }
        path(
          [
            [-11, -4],
            [12, -4],
            [17, 23],
            [2, 30, -17, 21],
          ],
          "#ffefca",
          gold,
          1.5,
        );
        oval(0, -17, 18, 19, "#ffbc8a", "#7b3826", 1);
        for (let i = 0; i < 9; i++)
          oval(17 * cos(PI + i * 0.39), -19 + 16 * sin(PI + i * 0.39), 6, 6, i % 2 ? gold : "#ed9e34", "#af5d20", 1);
        for (const i of [-1, 1]) {
          oval(7 * i, -15, 6, 5, "#462d36", gold, 1);
          line(
            [
              [7 * i - 3, -14],
              [i * 7, -17],
            ],
            white,
            1,
          );
        }
        line(
          [
            [-2, -15],
            [2, -15],
          ],
          "#402723",
          1.3,
        );
        line(
          [
            [-3, -5],
            [2, -6],
          ],
          "#612518",
          1.6,
        );
        oval(0, -46, 19, 4, null, gold, 2.4);
        transform(
          14,
          15,
          () => {
            rect(-13, -17, 26, 34, "#714023", 2);
            rect(-10, -14, 20, 26, "#fff6da");
            rect(-6, -18, 12, 6, "#9fa4ae", 1);
            for (let i = 0; i < 4; i++)
              line(
                [
                  [-6, i * 4 - 7],
                  [5, i * 4 - 7],
                ],
                "#876844",
                1,
              );
          },
          1,
          1,
          0.24,
        );
        transform(
          -20 - arm * 17,
          7 + arm * 22,
          () => {
            rect(-12, 4, 24, 6, "#b54031", 2);
            rect(-4, -7, 8, 12, "#a45421");
            oval(0, -6, 8, 6, gold);
            oval(7, 0, 6, 6, "#ffb182");
          },
          1,
          1,
          -0.5 + arm * 0.5,
        );
      },
      s,
      s,
      0.05 * sin(t / 155),
    );
  }

  const curtain = smooth(progress(t, 0, 460)),
    lift = smooth(progress(t, 330, 1100)),
    angelIn = back(progress(t, 610, 1330)),
    hit = progress(t, 1490, 1660),
    file = smooth(progress(t, 2100, 3200)),
    close = progress(t, 3120, 3590),
    end = smooth(progress(t, 3440, 4060)),
    opacity = curtain * (1 - end),
    open = smooth(progress(t, 1760, 2300)) * (1 - smooth(progress(t, 3170, 3400))),
    bounce = sin(close * TAU) * (1 - close);

  if (!opacity) {
    if (!end) transform(0, start - rowY, target);
    return;
  }
  fade(opacity, () => {
    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, "#110d29");
    g.addColorStop(0.65, "#64405b");
    g.addColorStop(1, "#e98a4d");
    rect(0, -height, width, height * 2, g);
    for (let i = 0; i < 68; i++)
      star(
        noise(i) * width,
        noise(400 + i) * height - Math.max(0, (height - 420) / 2),
        1.8 + 1.6 * sin(i + t / 201),
        gold,
      );
    transform(center, 137, () => {
      for (let i = 0; i < 44; i++) {
        transform(
          0,
          0,
          () => {
            path(
              [
                [0, 0],
                [232, -3],
                [270, 3],
              ],
              "#ffc45422",
            );
            line(
              [
                [40, 0],
                [118 + 85 * noise(i), 0],
              ],
              "#ffd87960",
              0.6,
            );
          },
          1,
          1,
          (TAU * i) / 44 + t / 5100,
        );
      }
    });
    glow(center, 138, 180, "#ffd455", 0.79);
    for (const close of [-1, 1])
      transform(
        close === 1 ? 0 : width,
        0,
        () => {
          for (let i = 0; i < 9; i++) {
            const x = 12 * i - 12;
            path(
              [
                [x, -4],
                [x + 18, -5],
                [x * 0.56, 82, 18, 146],
                [-5, 192, x * 0.33, 422],
                [x * 0.32 - 24, 422],
                [0, 186, 7, 142],
              ],
              i % 2 ? "#771930" : "#a82c37",
            );
          }
          path(
            [
              [0, 0],
              [84, 0],
              [74, 75, 12, 144],
            ],
            "#69182adc",
            gold,
            1.4,
          );
          line(
            [
              [0, 151],
              [18, 157],
              [26, 179],
            ],
            gold,
            4,
          );
          oval(26, 182, 4, 9, gold);
        },
        close,
        1,
      );
    rect(0, 316, width, height, "#fff1cf");
    for (let i = 0; i < 15; i++) oval(i * 27, 316 + 6 * sin(i + t / 300), 29, 25, "#fff1cf");
    for (let i = 0; i < 45; i++) {
      const x = noise(i + 124) * 390 - 20 + 7 * sin(t / 420 + i),
        y = 290 + noise(i + 125) * 135;
      oval(x, y, 17 + noise(i) * 31, 13 + noise(i) * 20, i % 3 ? "#fff2ce" : "#ffd49a", "#fff5cb");
    }
  });
  const cabinetY = 385 - 75 * back(progress(t, 1380, 2100)) + 7 * bounce;
  const y = lerp(start, rowY - 21, lift) + 167 * file,
    scale = 1 - 0.32 * lift - 0.415 * file;
  if (file < 1) {
    transform(
      center,
      y,
      () => {
        if (lift) {
          fade(lift, () => {
            line(
              [
                [-126, -36],
                [-126, -330],
              ],
              gold,
              2,
            );
            line(
              [
                [126, -36],
                [126, -330],
              ],
              gold,
              2,
            );
            rect(-172, -42, 344, 84, "#633122", 8, gold, 4);
            rect(-168, -37, 336, 74, "#2a1c22", 6, "#f4bd67", 2);
          });
        }
        transform(-center, -rowY, target);
        fade(easeOut(lift), () => {
          rect(-164, -34, 328, 68, "#fff0c6", 4);
          label("DEPARTMENT OF CLOSURE", -150, -15, 10, "#73411d", 800, "serif");
          label(name, -150, 7, 16, "#45241b", 700, "serif");
          label("FORM   78–B      •      THREAD   0001", -150, 25, 10, "#775834", 500, "monospace");
        });
        if (hit >= 0.97) stamp(74, 0, 1.26, -0.18, "#02766a", "APPROVED");
      },
      scale,
      scale,
      0.08 * sin(lift * TAU) + 0.03 * sin(file * TAU),
    );
  }
  fade(opacity, () => {
    glow(174, 62, 68, "#ffdb47", 0.46);
    oval(lerp(checkX, 174, lift), lerp(checkY, 65, lift), 10 + 33 * lift, 5 + 4 * lift, null, gold, 3);
  });
  const leave = smooth(progress(t, 1950, 2650));
  angel(271, lerp(-75, 91, angelIn) - 180 * leave, 0.94, t, hit * (1 - smooth(progress(t, 1670, 1880))));
  burst(232, 124, progress(t, 1660, 2130), 32, gold, 68);
  cabinet(center, cabinetY, back(progress(t, 1300, 1950)) * (1 - end), open);
  burst(174, 314, close, 70, gold, 123);
  if (close > 0)
    for (let i = 0; i < 23; i++)
      star(
        174 + 140 * sin(i * 7) * close,
        310 - 125 * noise(i) * sin(close * PI),
        sin(close * PI) * noise(i + 234) * 8,
        white,
      );
  const feather = progress(t, 3150, 4060);
  if (feather > 0)
    transform(
      262 - 64 * feather + 24 * sin(feather * 10),
      72 + 102 * feather,
      () => {
        oval(0, 0, 4, 14, white);
        line(
          [
            [0, -11],
            [0, 17],
          ],
          "#d39448",
        );
      },
      1,
      1,
      0.9 + sin(feather * 11),
      1 - feather ** 6,
    );
}
