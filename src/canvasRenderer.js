/**
 * 映像の縦横比 (stageAR) を保ったまま、ウィンドウサイズに合わせたステージ寸法を計算する。
 * reference/index.html の fitStage() と同じ比率・上限ルールを踏襲する。
 * @param {number} windowWidth
 * @param {number} windowHeight
 * @param {number} stageAR
 * @returns {{ width: number, height: number }}
 */
export function computeStageSize(windowWidth, windowHeight, stageAR) {
  const safeAR = typeof stageAR === 'number' && Number.isFinite(stageAR) && stageAR > 0
    ? stageAR
    : 9 / 16;
  const availW = Math.min(windowWidth * 0.96, 1200);
  const availH = Math.min(windowHeight * 0.78, 900);
  let w = Math.min(availW, availH * safeAR);
  let h = w / safeAR;
  if (h > availH) {
    h = availH;
    w = h * safeAR;
  }
  return {
    width: Math.max(1, Math.round(w)),
    height: Math.max(1, Math.round(h)),
  };
}

/**
 * 1件の描画データを Canvas 2D コンテキストへ描画する。
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} shape
 * @param {number} width
 * @param {number} height
 */
export function drawShape(ctx, shape, width, height) {
  ctx.strokeStyle = shape.color;
  ctx.lineWidth = Math.max(1, shape.width * width);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (shape.type === 'line') {
    if (!shape.points || shape.points.length < 2) return;
    ctx.beginPath();
    shape.points.forEach(([x, y], index) => {
      if (index === 0) ctx.moveTo(x * width, y * height);
      else ctx.lineTo(x * width, y * height);
    });
    ctx.stroke();
  } else if (shape.type === 'arrow') {
    const [x1, y1] = shape.start;
    const [x2, y2] = shape.end;
    const px1 = x1 * width;
    const py1 = y1 * height;
    const px2 = x2 * width;
    const py2 = y2 * height;

    ctx.beginPath();
    ctx.moveTo(px1, py1);
    ctx.lineTo(px2, py2);
    ctx.stroke();

    const ang = Math.atan2(py2 - py1, px2 - px1);
    const head = Math.max(10, shape.width * width * 4);
    ctx.beginPath();
    ctx.moveTo(px2, py2);
    ctx.lineTo(px2 - head * Math.cos(ang - Math.PI / 7), py2 - head * Math.sin(ang - Math.PI / 7));
    ctx.moveTo(px2, py2);
    ctx.lineTo(px2 - head * Math.cos(ang + Math.PI / 7), py2 - head * Math.sin(ang + Math.PI / 7));
    ctx.stroke();
  } else if (shape.type === 'circle') {
    const [x1, y1] = shape.start;
    const [x2, y2] = shape.end;
    ctx.beginPath();
    ctx.ellipse(
      ((x1 + x2) / 2) * width,
      ((y1 + y2) / 2) * height,
      (Math.abs(x2 - x1) / 2) * width,
      (Math.abs(y2 - y1) / 2) * height,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
  }
}
