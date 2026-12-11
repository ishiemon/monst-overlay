import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addShape,
  clearByUser,
  createDrawingStore,
  mergeSync,
  undoByUser,
  validateShape,
} from '../src/drawingStore.js';
import { getOrCreateUserId, resolveRoomId } from '../src/session.js';
import { computeStageSize } from '../src/canvasRenderer.js';

const lineA1 = {
  id: 's-a1',
  userId: 'user-a',
  type: 'line',
  color: '#ff5252',
  points: [[0.1, 0.2], [0.3, 0.4]],
  width: 0.006,
};

const arrowA2 = {
  id: 's-a2',
  userId: 'user-a',
  type: 'arrow',
  color: '#ff5252',
  start: [0.2, 0.2],
  end: [0.6, 0.7],
  width: 0.006,
};

const circleB1 = {
  id: 's-b1',
  userId: 'user-b',
  type: 'circle',
  color: '#448aff',
  start: [0.4, 0.4],
  end: [0.7, 0.7],
  width: 0.006,
};

const lineB2 = {
  id: 's-b2',
  userId: 'user-b',
  type: 'line',
  color: '#448aff',
  points: [[0.5, 0.5], [0.8, 0.9]],
  width: 0.006,
};

test('validateShape: SPEC 準拠の line / arrow / circle を許可し不正データを拒否する', () => {
  assert.equal(validateShape(lineA1), true);
  assert.equal(validateShape(arrowA2), true);
  assert.equal(validateShape(circleB1), true);

  assert.equal(validateShape(null), false);
  assert.equal(validateShape({ ...lineA1, id: '' }), false);
  assert.equal(validateShape({ ...lineA1, userId: '' }), false);
  assert.equal(validateShape({ ...lineA1, points: [[0.1, 0.2]] }), false);
  assert.equal(validateShape({ ...arrowA2, start: [NaN, 0.2] }), false);
  assert.equal(validateShape({ ...circleB1, width: 0 }), false);
  assert.equal(validateShape({ ...lineA1, type: 'rect' }), false);
});

test('addShape: 描画を追加し、同一 id の重複追加を無視する', () => {
  const s1 = addShape([], lineA1);
  assert.equal(s1.changed, true);
  assert.deepEqual(s1.shapes, [lineA1]);

  const dup = addShape(s1.shapes, { ...lineA1, color: '#ffffff' });
  assert.equal(dup.changed, false);
  assert.deepEqual(dup.shapes, [lineA1]);

  const s2 = addShape(s1.shapes, circleB1);
  assert.equal(s2.changed, true);
  assert.deepEqual(s2.shapes, [lineA1, circleB1]);
});

test('undoByUser: 送信者 userId に一致する最後の1件だけを消し、他人の描画は消さない', () => {
  const initial = [lineA1, circleB1, arrowA2, lineB2];

  // 最後が user-b の描画でも、user-a の undo は arrowA2 のみを消す
  const afterA = undoByUser(initial, 'user-a');
  assert.equal(afterA.changed, true);
  assert.deepEqual(afterA.shapes.map((s) => s.id), ['s-a1', 's-b1', 's-b2']);

  // user-a をもう一度 undo すると lineA1 が消え、user-b の描画は残る
  const afterA2 = undoByUser(afterA.shapes, 'user-a');
  assert.equal(afterA2.changed, true);
  assert.deepEqual(afterA2.shapes.map((s) => s.id), ['s-b1', 's-b2']);

  // user-a の描画が0件になった後の undo は何も消さない（他人の描画は消えない）
  const afterA3 = undoByUser(afterA2.shapes, 'user-a');
  assert.equal(afterA3.changed, false);
  assert.deepEqual(afterA3.shapes.map((s) => s.id), ['s-b1', 's-b2']);
});

test('undoByUser: 存在しないまたは空の userId では何も変更しない', () => {
  const initial = [lineA1, circleB1];
  assert.equal(undoByUser(initial, 'user-c').changed, false);
  assert.equal(undoByUser(initial, '').changed, false);
  assert.equal(undoByUser(initial, null).changed, false);
  assert.equal(undoByUser(initial, undefined).changed, false);
});

test('clearByUser: 送信者 userId の描画だけを全消しし、他人の描画を順序どおり残す', () => {
  const initial = [lineA1, circleB1, arrowA2, lineB2];

  const afterClearA = clearByUser(initial, 'user-a');
  assert.equal(afterClearA.changed, true);
  assert.deepEqual(afterClearA.shapes.map((s) => s.id), ['s-b1', 's-b2']);

  // 他人が clear しても残った user-b の描画は別の userId では消えない
  const afterClearC = clearByUser(afterClearA.shapes, 'user-c');
  assert.equal(afterClearC.changed, false);
  assert.deepEqual(afterClearC.shapes.map((s) => s.id), ['s-b1', 's-b2']);

  // 空・不正 userId は無効
  assert.equal(clearByUser(initial, '').changed, false);
  assert.equal(clearByUser(initial, undefined).changed, false);
});

test('mergeSync: 後入室者が複数ピアの sync を受けても id 重複除去してマージする', () => {
  // ピア A とピア B から同一描画を含む全量 sync を順に受信する想定
  const syncFromA = [lineA1, circleB1, arrowA2];
  const syncFromB = [lineA1, circleB1, arrowA2, lineB2];

  const first = mergeSync([], syncFromA);
  assert.equal(first.changed, true);
  assert.equal(first.addedCount, 3);
  assert.deepEqual(first.shapes.map((s) => s.id), ['s-a1', 's-b1', 's-a2']);

  const second = mergeSync(first.shapes, syncFromB);
  assert.equal(second.changed, true);
  assert.equal(second.addedCount, 1);
  assert.deepEqual(second.shapes.map((s) => s.id), ['s-a1', 's-b1', 's-a2', 's-b2']);

  // 同じ sync を再受信しても増えない
  const third = mergeSync(second.shapes, syncFromB);
  assert.equal(third.changed, false);
  assert.equal(third.addedCount, 0);
});

test('mergeSync: 単一 sync 内の重複 id や不正データを含んでいても安全に取り込む', () => {
  const dirtyPayload = [lineA1, { ...lineA1 }, { id: 'bad', type: 'line' }, circleB1];
  const res = mergeSync([], dirtyPayload);
  assert.equal(res.changed, true);
  assert.equal(res.addedCount, 2);
  assert.deepEqual(res.shapes.map((s) => s.id), ['s-a1', 's-b1']);
});

test('createDrawingStore: 複数ユーザーの描画・sync・リロード後 undo/clear の一貫性を保つ', () => {
  const peerA = createDrawingStore();
  const peerB = createDrawingStore();
  const lateJoinerC = createDrawingStore();

  // A と B が描画して相互に add 同期
  assert.equal(peerA.add(lineA1), true);
  assert.equal(peerB.add(lineA1), true);
  assert.equal(peerA.add(circleB1), true);
  assert.equal(peerB.add(circleB1), true);
  assert.equal(peerA.add(arrowA2), true);
  assert.equal(peerB.add(arrowA2), true);

  // 後入室 C が A と B の両方から sync を受信
  assert.equal(lateJoinerC.sync(peerA.getShapes()), true);
  assert.equal(lateJoinerC.sync(peerB.getShapes()), false);
  assert.deepEqual(lateJoinerC.getShapes().map((s) => s.id), ['s-a1', 's-b1', 's-a2']);

  // A が undo、B が clear を各自で送受信しても所有者判定が一致する
  assert.equal(peerA.undo('user-a'), true);
  assert.equal(peerB.undo('user-a'), true);
  assert.equal(lateJoinerC.undo('user-a'), true);

  assert.equal(peerA.clear('user-b'), true);
  assert.equal(peerB.clear('user-b'), true);
  assert.equal(lateJoinerC.clear('user-b'), true);

  assert.deepEqual(peerA.getShapes().map((s) => s.id), ['s-a1']);
  assert.deepEqual(peerB.getShapes().map((s) => s.id), ['s-a1']);
  assert.deepEqual(lateJoinerC.getShapes().map((s) => s.id), ['s-a1']);
});

test('getOrCreateUserId: sessionStorage 相当のストレージでリロード後も同一 ID を維持する', () => {
  const map = new Map();
  const mockStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
  };

  const first = getOrCreateUserId(mockStorage);
  assert.match(first, /^u[0-9a-z]{8}$/);
  const afterReload = getOrCreateUserId(mockStorage);
  assert.equal(afterReload, first);
});

test('resolveRoomId: URL の room パラメータがあれば採用し、無ければ生成する', () => {
  const existing = resolveRoomId('?room=abc12345');
  assert.deepEqual(existing, { roomId: 'abc12345', created: false });

  const generated = resolveRoomId('');
  assert.equal(generated.created, true);
  assert.match(generated.roomId, /^[0-9a-z]{8}$/);
});

test('computeStageSize: 縦横比を維持したままウィンドウ内に収める', () => {
  const portrait = computeStageSize(1280, 800, 9 / 16);
  assert.equal(portrait.height, 624);
  assert.equal(portrait.width, Math.round(624 * (9 / 16)));

  const landscape = computeStageSize(1280, 800, 16 / 9);
  assert.equal(landscape.height, 624);
  assert.equal(landscape.width, Math.round(624 * (16 / 9)));
});
