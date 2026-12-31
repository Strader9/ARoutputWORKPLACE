// Synthetic test input only. No animation state or ground truth is passed to the tracker.
export async function replay(ctx, url, layers = false) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const desk = document.createElement("canvas");
  desk.width = 800;
  desk.height = 960;
  const g = desk.getContext("2d");
  let seed = 8;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  g.fillStyle = "#967b61";
  g.fillRect(0, 0, 800, 960);
  for (let j = 0; j < 23000; j++) {
    g.fillStyle = rand() < 0.5 ? "#482c1859" : "#ffedcb66";
    g.fillRect(rand() * 800, rand() * 960, 3 + rand() * 29, 1 + rand() * 5);
  }
  return (i) => {
    if (layers) {
      // Pure pixel generator: a lateral scan and a card lifted sideways.
      // The worker has no access to this motion or the depth parameters.
      const F = 320 / Math.tan(Math.PI / 8);
      const x =
        i <= 16 ? i * 0.011 : i <= 38 ? 0.176 : 0.176 - (0.31 * (i - 38)) / 42;
      for (let j = 0; j < 6; j++) {
        const z = [2.45, 3.5, 4.4][j % 3];
        ctx.drawImage(
          desk,
          150 + (x * F) / z,
          100 + j * 110,
          480,
          110,
          0,
          j * 110,
          480,
          110,
        );
      }
      const w = F / 3,
        h = (w * img.naturalHeight) / img.naturalWidth;
      if (i < 38)
        ctx.drawImage(
          img,
          240 - w / 2 - (x * F) / 3 + Math.max(0, i - 16) * 24,
          320 - h / 2,
          w,
          h,
        );
      return;
    }
    ctx.save();
    const t = Math.min(1, Math.max(0, (i - 25) / 55));
    ctx.translate(240 + 62 * t, 320 - 39 * t);
    ctx.rotate(t * 0.105);
    ctx.scale(1 + t * 0.1, 1 + t * 0.1);
    ctx.drawImage(desk, -400, -480);
    const r = img.naturalHeight / img.naturalWidth,
      w = Math.min(264, 365 / r);
    if (i < 25) ctx.drawImage(img, -w / 2 + i * 16, (-w * r) / 2, w, w * r);
    ctx.restore();
  };
}
