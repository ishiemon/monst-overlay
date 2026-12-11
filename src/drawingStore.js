/**
 * 座標が [x, y] の有限数値ペアかどうかを検証する。
 * @param {unknown} point
 * @returns {boolean}
 */
export function isValidPoint(point) {
  return (
    Array.isArray(point) &&
    point.length === 2 &&
    typeof point[0] === 'number' &&
    Number.isFinite(point[0]) &&
    typeof point[1] === 'number' &&
    Number.isFinite(point[1])
  );
}

/**
 * 描画データの妥当性を検証する。
 * SPEC 形式: { id, userId, type: 'line'|'arrow'|'circle', color, points または start/end, width }
 * @param {unknown} shape
 * @returns {boolean}
 */
export function validateShape(shape) {
  if (!shape || typeof shape !== 'object') return false;
  if (typeof shape.id !== 'string' || shape.id.length === 0) return false;
  if (typeof shape.userId !== 'string' || shape.userId.length === 0) return false;
  if (typeof shape.color !== 'string' || shape.color.length === 0) return false;
  if (typeof shape.width !== 'number' || !Number.isFinite(shape.width) || shape.width <= 0) {
    return false;
  }

  if (shape.type === 'line') {
    return (
      Array.isArray(shape.points) &&
      shape.points.length >= 2 &&
      shape.points.every(isValidPoint)
    );
  }

  if (shape.type === 'arrow' || shape.type === 'circle') {
    return isValidPoint(shape.start) && isValidPoint(shape.end);
  }

  return false;
}

/**
 * 描画1件を追加する（id で重複除去）。
 * @param {Array<object>} shapes
 * @param {object} shape
 * @returns {{ shapes: Array<object>, changed: boolean }}
 */
export function addShape(shapes, shape) {
  if (!validateShape(shape)) {
    return { shapes, changed: false };
  }
  if (shapes.some((s) => s.id === shape.id)) {
    return { shapes, changed: false };
  }
  return { shapes: [...shapes, shape], changed: true };
}

/**
 * 送信者 userId に一致する最後の1件だけを消す（受信側での所有者判定）。
 * 他人の描画は一切消さない。
 * @param {Array<object>} shapes
 * @param {string} senderUserId
 * @returns {{ shapes: Array<object>, changed: boolean }}
 */
export function undoByUser(shapes, senderUserId) {
  if (typeof senderUserId !== 'string' || senderUserId.length === 0) {
    return { shapes, changed: false };
  }
  let targetIndex = -1;
  for (let i = shapes.length - 1; i >= 0; i -= 1) {
    if (shapes[i].userId === senderUserId) {
      targetIndex = i;
      break;
    }
  }
  if (targetIndex === -1) {
    return { shapes, changed: false };
  }
  const next = [...shapes.slice(0, targetIndex), ...shapes.slice(targetIndex + 1)];
  return { shapes: next, changed: true };
}

/**
 * 送信者 userId に一致する描画をすべて消す（受信側での所有者判定）。
 * 他人の描画は順序を保ったまま残す。
 * @param {Array<object>} shapes
 * @param {string} senderUserId
 * @returns {{ shapes: Array<object>, changed: boolean }}
 */
export function clearByUser(shapes, senderUserId) {
  if (typeof senderUserId !== 'string' || senderUserId.length === 0) {
    return { shapes, changed: false };
  }
  const next = shapes.filter((s) => s.userId !== senderUserId);
  if (next.length === shapes.length) {
    return { shapes, changed: false };
  }
  return { shapes: next, changed: true };
}

/**
 * sync で受け取った描画リストを id 重複除去してマージする。
 * 既存の描画は消さず、未登録かつ妥当な描画のみ末尾へ追加する。
 * @param {Array<object>} shapes
 * @param {Array<object>} incomingShapes
 * @returns {{ shapes: Array<object>, changed: boolean, addedCount: number }}
 */
export function mergeSync(shapes, incomingShapes) {
  if (!Array.isArray(incomingShapes)) {
    return { shapes, changed: false, addedCount: 0 };
  }
  const seenIds = new Set(shapes.map((s) => s.id));
  const merged = [...shapes];
  let addedCount = 0;

  for (const candidate of incomingShapes) {
    if (!validateShape(candidate)) continue;
    if (seenIds.has(candidate.id)) continue;
    seenIds.add(candidate.id);
    merged.push(candidate);
    addedCount += 1;
  }

  return {
    shapes: addedCount > 0 ? merged : shapes,
    changed: addedCount > 0,
    addedCount,
  };
}

/**
 * UI から独立した描画状態ストアを生成する。
 * @param {Array<object>} [initialShapes]
 */
export function createDrawingStore(initialShapes = []) {
  let shapes = Array.isArray(initialShapes) ? initialShapes.filter(validateShape) : [];

  return {
    getShapes() {
      return [...shapes];
    },
    add(shape) {
      const res = addShape(shapes, shape);
      if (res.changed) shapes = res.shapes;
      return res.changed;
    },
    undo(senderUserId) {
      const res = undoByUser(shapes, senderUserId);
      if (res.changed) shapes = res.shapes;
      return res.changed;
    },
    clear(senderUserId) {
      const res = clearByUser(shapes, senderUserId);
      if (res.changed) shapes = res.shapes;
      return res.changed;
    },
    sync(incomingShapes) {
      const res = mergeSync(shapes, incomingShapes);
      if (res.changed) shapes = res.shapes;
      return res.changed;
    },
  };
}
