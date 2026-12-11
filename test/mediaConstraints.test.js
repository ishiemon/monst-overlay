import test from 'node:test';
import assert from 'node:assert/strict';

import { VIDEO_MAX_FPS } from '../src/config.js';
import {
  applyVideoTrackFrameRateLimit,
  buildDisplayMediaConstraints,
  buildVideoTrackConstraints,
} from '../src/mediaConstraints.js';

test('VIDEO_MAX_FPS: 既定の上限フレームレートが 15 である', () => {
  assert.equal(VIDEO_MAX_FPS, 15);
});

test('buildVideoTrackConstraints: 解像度制約を付けず frameRate.max のみを組み立てる', () => {
  const defaultConstraints = buildVideoTrackConstraints();
  assert.deepEqual(defaultConstraints, { frameRate: { max: 15 } });
  assert.deepEqual(Object.keys(defaultConstraints), ['frameRate']);
  assert.deepEqual(Object.keys(defaultConstraints.frameRate), ['max']);

  assert.deepEqual(buildVideoTrackConstraints(10), { frameRate: { max: 10 } });
  assert.deepEqual(buildVideoTrackConstraints(30), { frameRate: { max: 30 } });
  assert.deepEqual(buildVideoTrackConstraints(7.5), { frameRate: { max: 7.5 } });

  // 呼び出しごとに独立した新しいオブジェクトを返す
  const first = buildVideoTrackConstraints();
  first.frameRate.max = 999;
  assert.deepEqual(buildVideoTrackConstraints(), { frameRate: { max: 15 } });

  for (const invalid of [0, -15, NaN, Infinity, -Infinity, '15', null]) {
    assert.throws(() => buildVideoTrackConstraints(invalid), RangeError);
  }
});

test('buildDisplayMediaConstraints: getDisplayMedia 用の video 制約のみを返し解像度制約を含めない', () => {
  const defaultDisplay = buildDisplayMediaConstraints();
  assert.deepEqual(defaultDisplay, {
    video: { frameRate: { max: 15 } },
  });
  assert.deepEqual(Object.keys(defaultDisplay), ['video']);
  assert.deepEqual(Object.keys(defaultDisplay.video), ['frameRate']);
  assert.deepEqual(Object.keys(defaultDisplay.video.frameRate), ['max']);

  assert.deepEqual(buildDisplayMediaConstraints(12), {
    video: { frameRate: { max: 12 } },
  });

  for (const invalid of [0, -1, NaN, '15']) {
    assert.throws(() => buildDisplayMediaConstraints(invalid), RangeError);
  }
});

test('applyVideoTrackFrameRateLimit: applyConstraints 成功時は applied=true を返し、失敗や未対応時も例外を投げず続行できる', async () => {
  const appliedCalls = [];
  const okTrack = {
    async applyConstraints(constraints) {
      appliedCalls.push(constraints);
    },
  };

  const okRes = await applyVideoTrackFrameRateLimit(okTrack);
  assert.deepEqual(okRes, {
    applied: true,
    constraints: { frameRate: { max: 15 } },
    error: null,
  });
  assert.deepEqual(appliedCalls, [{ frameRate: { max: 15 } }]);

  const customRes = await applyVideoTrackFrameRateLimit(okTrack, 10);
  assert.deepEqual(customRes, {
    applied: true,
    constraints: { frameRate: { max: 10 } },
    error: null,
  });
  assert.deepEqual(appliedCalls[1], { frameRate: { max: 10 } });

  const rejectedErr = new Error('OverconstrainedError');
  const rejectingTrack = {
    async applyConstraints() {
      throw rejectedErr;
    },
  };
  const rejectRes = await applyVideoTrackFrameRateLimit(rejectingTrack);
  assert.equal(rejectRes.applied, false);
  assert.deepEqual(rejectRes.constraints, { frameRate: { max: 15 } });
  assert.equal(rejectRes.error, rejectedErr);

  const syncErr = new Error('Sync failure');
  const syncThrowingTrack = {
    applyConstraints() {
      throw syncErr;
    },
  };
  const syncRes = await applyVideoTrackFrameRateLimit(syncThrowingTrack);
  assert.equal(syncRes.applied, false);
  assert.deepEqual(syncRes.constraints, { frameRate: { max: 15 } });
  assert.equal(syncRes.error, syncErr);

  for (const missingTrack of [null, undefined, {}]) {
    const missingRes = await applyVideoTrackFrameRateLimit(missingTrack);
    assert.deepEqual(missingRes, {
      applied: false,
      constraints: { frameRate: { max: 15 } },
      error: null,
    });
  }
});
