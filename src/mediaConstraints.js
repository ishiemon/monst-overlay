import { VIDEO_MAX_FPS } from './config.js';

/**
 * video track に適用するフレームレート上限制約を組み立てる。
 * 解像度制約（width / height 等）は付けず、ネイティブ解像度のまま FPS 上限のみ指定する。
 * @param {number} [maxFps]
 * @returns {{ frameRate: { max: number } }}
 */
export function buildVideoTrackConstraints(maxFps = VIDEO_MAX_FPS) {
  if (typeof maxFps !== 'number' || !Number.isFinite(maxFps) || maxFps <= 0) {
    throw new RangeError('maxFps は正の有限数で指定してください');
  }
  return {
    frameRate: { max: maxFps },
  };
}

/**
 * getDisplayMedia へ渡す制約オブジェクトを組み立てる。
 * @param {number} [maxFps]
 * @returns {{ video: { frameRate: { max: number } } }}
 */
export function buildDisplayMediaConstraints(maxFps = VIDEO_MAX_FPS) {
  return {
    video: buildVideoTrackConstraints(maxFps),
  };
}

/**
 * 取り込み済み video track へ frameRate 上限の applyConstraints を安全に適用する。
 * ブラウザが制約を拒否した場合でも例外を投げず、フォールバック情報を返して取り込みを続行できるようにする。
 * @param {{ applyConstraints?: (constraints: MediaTrackConstraints) => Promise<void> } | null | undefined} videoTrack
 * @param {number} [maxFps]
 * @returns {Promise<{ applied: boolean, constraints: { frameRate: { max: number } }, error: unknown }>}
 */
export async function applyVideoTrackFrameRateLimit(videoTrack, maxFps = VIDEO_MAX_FPS) {
  const constraints = buildVideoTrackConstraints(maxFps);
  if (!videoTrack || typeof videoTrack.applyConstraints !== 'function') {
    return { applied: false, constraints, error: null };
  }
  try {
    await videoTrack.applyConstraints(constraints);
    return { applied: true, constraints, error: null };
  } catch (error) {
    return { applied: false, constraints, error };
  }
}
