import {
  CREDENTIALS_ENDPOINT,
  DEFAULT_COLOR,
  DEFAULT_STAGE_AR,
  LINE_WIDTH,
  PRESET_COLORS,
  PRESET_COLOR_LABELS,
  VIDEO_MAX_FPS,
} from './config.js';
import { createDrawingStore } from './drawingStore.js';
import {
  clearPassphrase,
  generateRandomId,
  getOrCreateUserId,
  getSavedPassphrase,
  resolveRoomId,
  savePassphrase,
} from './session.js';
import { computeStageSize, drawShape } from './canvasRenderer.js';
import { createRoomClient } from './roomClient.js';
import { buildRtcConfig, requestTurnCredentials } from './turnGate.js';
import { applyVideoTrackFrameRateLimit, buildDisplayMediaConstraints } from './mediaConstraints.js';

// ---------- 部屋と自分の ID ----------
const { roomId, created: roomCreated } = resolveRoomId(window.location.search);
if (roomCreated) {
  const params = new URLSearchParams(window.location.search);
  params.set('room', roomId);
  const nextUrl = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
  window.history.replaceState(null, '', nextUrl);
}

const inviteEl = document.getElementById('invite');
const copyInviteBtn = document.getElementById('copyInviteBtn');
inviteEl.textContent = window.location.href;

// リロードしても同じ ID を使い続ける（自分の線を消せる状態を保つため）
const userId = getOrCreateUserId(window.sessionStorage);

// ---------- DOM 参照 ----------
const toolbarEl = document.getElementById('toolbar');
const swatchesEl = document.getElementById('swatches');
const colorPicker = document.getElementById('colorPicker');
const toolButtons = [...document.querySelectorAll('#toolbar button.tool')];
const undoBtn = document.getElementById('undoBtn');
const clearBtn = document.getElementById('clearBtn');
const captureBtn = document.getElementById('captureBtn');
const peerInfo = document.getElementById('peerInfo');
const statusEl = document.getElementById('status');
const stage = document.getElementById('stage');
const video = document.getElementById('bgVideo');
const canvas = document.getElementById('drawCanvas');
const ctx = canvas.getContext('2d');
const gateDialog = document.getElementById('gateDialog');
const gateRoomInfo = document.getElementById('gateRoomInfo');
const gateMessage = document.getElementById('gateMessage');
const gateForm = document.getElementById('gateForm');
const passphraseInput = document.getElementById('passphraseInput');
const togglePassphraseBtn = document.getElementById('togglePassphraseBtn');
const gateError = document.getElementById('gateError');
const enterRoomBtn = document.getElementById('enterRoomBtn');

function setStatus(text) {
  statusEl.textContent = text;
}

copyInviteBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    setStatus('招待リンクをコピーしました');
  } catch {
    setStatus('招待リンクのコピーに失敗しました');
  }
});

// ---------- ツールバーのキーボード移動フォールバック ----------
function installToolbarRovingTabindex(bar) {
  if ('focusGroup' in HTMLElement.prototype) return;
  const items = [...bar.querySelectorAll('button, input')];
  if (items.length === 0) return;

  items.forEach((item, index) => {
    item.tabIndex = index === 0 ? 0 : -1;
  });

  bar.addEventListener('focusin', ({ target }) => {
    if (!items.includes(target)) return;
    items.forEach((item) => {
      item.tabIndex = item === target ? 0 : -1;
    });
  });

  bar.addEventListener('keydown', (ev) => {
    const currentIndex = items.indexOf(document.activeElement);
    if (currentIndex === -1) return;

    const rtl = window.getComputedStyle(bar).direction === 'rtl';
    let nextIndex = null;
    if (ev.key === 'ArrowRight') {
      nextIndex = (currentIndex + (rtl ? -1 : 1) + items.length) % items.length;
    } else if (ev.key === 'ArrowLeft') {
      nextIndex = (currentIndex + (rtl ? 1 : -1) + items.length) % items.length;
    } else if (ev.key === 'Home') {
      nextIndex = 0;
    } else if (ev.key === 'End') {
      nextIndex = items.length - 1;
    }

    if (nextIndex !== null) {
      ev.preventDefault();
      items[nextIndex].focus();
    }
  });
}

// ---------- 色と道具 ----------
let tool = 'line';
let color = DEFAULT_COLOR;
let draft = null;

function setColor(nextColor) {
  const normalized = nextColor.toLowerCase();
  color = normalized;
  colorPicker.value = normalized;
  for (const el of swatchesEl.children) {
    el.setAttribute('aria-pressed', el.dataset.color === normalized ? 'true' : 'false');
  }
}

for (const preset of PRESET_COLORS) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'swatch';
  btn.dataset.color = preset;
  btn.style.background = preset;
  const label = PRESET_COLOR_LABELS[preset] || preset;
  btn.setAttribute('aria-label', `色: ${label}`);
  btn.title = label;
  btn.setAttribute('aria-pressed', preset === color ? 'true' : 'false');
  btn.addEventListener('click', () => setColor(preset));
  swatchesEl.appendChild(btn);
}

colorPicker.addEventListener('input', () => setColor(colorPicker.value));

for (const btn of toolButtons) {
  btn.addEventListener('click', () => {
    tool = btn.dataset.tool;
    for (const other of toolButtons) {
      other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
    }
  });
}

installToolbarRovingTabindex(toolbarEl);

// ---------- ステージと描画 ----------
const drawingStore = createDrawingStore();
let stageAR = DEFAULT_STAGE_AR;

function fitStage() {
  const { width, height } = computeStageSize(window.innerWidth, window.innerHeight, stageAR);
  stage.style.width = `${width}px`;
  stage.style.height = `${height}px`;
}

function fitCanvas() {
  fitStage();
  const rect = stage.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  redraw();
}

function draftToShape(d) {
  if (d.type === 'line') {
    return { type: 'line', color, width: LINE_WIDTH, points: d.points };
  }
  return { type: d.type, color, width: LINE_WIDTH, start: d.start, end: d.end };
}

function redraw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const shape of drawingStore.getShapes()) {
    drawShape(ctx, shape, canvas.width, canvas.height);
  }
  if (draft) {
    drawShape(ctx, draftToShape(draft), canvas.width, canvas.height);
  }
}

window.addEventListener('resize', fitCanvas);

function stagePos(ev) {
  const rect = stage.getBoundingClientRect();
  return [
    Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width)),
    Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height)),
  ];
}

// ---------- 映像共有状態 ----------
let localStream = null;
let remoteStream = null;
let remoteVideoPeerId = null;
let startingCapture = false;

function clearVideoIfMatches(targetStream) {
  if (video.srcObject === targetStream) {
    video.srcObject = null;
    stageAR = DEFAULT_STAGE_AR;
    fitCanvas();

// ---------- 起動時：合言葉ゲート表示・sessionStorage 復元 ----------
gateRoomInfo.textContent = `部屋 ID: ${roomId}`;
setStatus('合言葉の入力待ちです');
updatePeerCount();
gateDialog.showModal();

const savedPassphrase = getSavedPassphrase(window.sessionStorage);
if (savedPassphrase) {
  passphraseInput.value = savedPassphrase;
  attemptJoin(savedPassphrase, { fromSaved: true });
}
  }
}

function updatePeerCount() {
  if (!roomClient) {
    peerInfo.textContent = '未入室';
    return;
  }
  peerInfo.textContent = `参加者 ${roomClient.getPeerCount()}人`;
}

// ---------- Trystero ルーム通信 ----------
let roomClient = null;
let joining = false;

function enterRoom(iceServers) {
  const rtcConfig = buildRtcConfig(iceServers);
  roomClient = createRoomClient({
    roomId,
    rtcConfig,
    handlers: {
      onPeerJoin(peerId) {
        updatePeerCount();
        setStatus('新しい参加者が入室しました');
        // 後入室者へ現在の描画全量を送信する
        roomClient.sendSync(drawingStore.getShapes(), peerId);
        // 画面取り込み中なら、後入室者へも映像を送る
        if (localStream) {
          roomClient.addStream(localStream, peerId);
        }
      },
      onPeerLeave(peerId) {
        updatePeerCount();
        if (remoteVideoPeerId === peerId && remoteStream) {
          clearVideoIfMatches(remoteStream);
          remoteStream = null;
          remoteVideoPeerId = null;
          setStatus('映像が終わりました');
        }
      },
      onAdd(shape) {
        if (drawingStore.add(shape)) {
          redraw();
        }
      },
      onUndo(senderUserId) {
        if (drawingStore.undo(senderUserId)) {
          redraw();
        }
      },
      onClear(senderUserId) {
        if (drawingStore.clear(senderUserId)) {
          redraw();
        }
      },
      onSync(incomingShapes) {
        if (drawingStore.sync(incomingShapes)) {
          redraw();
        }
      },
      onPeerStream(stream, peerId) {
        remoteStream = stream;
        remoteVideoPeerId = peerId;
        video.srcObject = stream;
        setStatus('映像を受信しています');

        const handleStreamEnd = () => {
          const tracks = stream.getTracks();
          if (tracks.length === 0 || tracks.every((t) => t.readyState === 'ended')) {
            if (remoteStream === stream) {
              remoteStream = null;
              remoteVideoPeerId = null;
            }
            clearVideoIfMatches(stream);
            setStatus('映像が終わりました');
          }
        };

        for (const track of stream.getTracks()) {
          track.addEventListener('ended', handleStreamEnd);
        }
        stream.addEventListener('removetrack', handleStreamEnd);
      },
      onError(error) {
        console.warn('[roomClient] error:', error);
        setStatus(`通信エラー: ${error.message || error.code || '接続を確認してください'}`);
      },
    },
  });

  setStatus(`部屋 ${roomId} に入室しました（TURN 中継対応で接続待機中）`);
  updatePeerCount();
  if (gateDialog.open) {
    gateDialog.close();
  }
}

// ---------- 合言葉ゲート UI ----------
function setGateError(message) {
  if (message) {
    gateError.textContent = `エラー: ${message}`;
    passphraseInput.setAttribute('aria-invalid', 'true');
    passphraseInput.setAttribute('aria-describedby', 'gateError');
  } else {
    gateError.textContent = '';
    passphraseInput.setAttribute('aria-invalid', 'false');
    passphraseInput.removeAttribute('aria-describedby');
  }
}

function setGateBusy(busy, message) {
  passphraseInput.disabled = busy;
  togglePassphraseBtn.disabled = busy;
  enterRoomBtn.disabled = busy;
  enterRoomBtn.textContent = busy ? '入室中…' : '入室する';
  if (typeof message === 'string') {
    gateMessage.textContent = message;
  }
}

togglePassphraseBtn.addEventListener('click', () => {
  const show = passphraseInput.type === 'password';
  passphraseInput.type = show ? 'text' : 'password';
  togglePassphraseBtn.setAttribute('aria-pressed', show ? 'true' : 'false');
  togglePassphraseBtn.setAttribute('aria-label', show ? '合言葉を隠す' : '合言葉を表示する');
  togglePassphraseBtn.textContent = show ? '隠す' : '表示';
});

passphraseInput.addEventListener('input', () => {
  if (gateError.textContent) {
    setGateError('');
  }
});

// 未入室のまま Escape 等でゲートが閉じられないようにする
gateDialog.addEventListener('cancel', (ev) => {
  if (!roomClient) {
    ev.preventDefault();
  }
});

gateDialog.addEventListener('close', () => {
  if (!roomClient && !gateDialog.open) {
    gateDialog.showModal();
  }
});

async function attemptJoin(passphrase, { fromSaved = false } = {}) {
  if (joining || roomClient) return;
  setGateError('');

  if (typeof passphrase !== 'string' || passphrase.trim().length === 0) {
    setGateError('合言葉を入力してください。合言葉を入力して「入室する」を押してください。');
    passphraseInput.focus();
    return;
  }

  joining = true;
  setGateBusy(
    true,
    fromSaved
      ? '保存済みの合言葉で接続情報を取得しています…'
      : '中継サーバーの接続情報を取得しています…',
  );

  const result = await requestTurnCredentials({
    endpoint: CREDENTIALS_ENDPOINT,
    passphrase,
  });

  joining = false;

  if (result.ok) {
    savePassphrase(window.sessionStorage, passphrase);
    setGateBusy(false, '');
    enterRoom(result.iceServers);
    return;
  }

  // 失敗時は素通しで入室せず、理由と再試行の案内を画面に出す
  setGateBusy(false, 'この部屋に入るには合言葉が必要です。');
  if (result.code === 'unauthorized') {
    clearPassphrase(window.sessionStorage);
    if (fromSaved) {
      passphraseInput.value = '';
      setGateError(
        '保存されていた合言葉が一致しませんでした。正しい合言葉を入力して、もう一度「入室する」を押してください。',
      );
    } else {
      setGateError(`${result.reason}${result.retryHint}`);
    }
    passphraseInput.focus();
    passphraseInput.select();
    return;
  }

  setGateError(`${result.reason}${result.retryHint}`);
  passphraseInput.focus();
}

gateForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  attemptJoin(passphraseInput.value, { fromSaved: false });
});

// ---------- ポインター描画 ----------
canvas.addEventListener('pointerdown', (ev) => {
  if (!roomClient) return;
  if (ev.button !== 0 && ev.pointerType === 'mouse') return;
  canvas.setPointerCapture(ev.pointerId);
  const p = stagePos(ev);
  if (tool === 'line') {
    draft = { type: 'line', points: [p] };
  } else {
    draft = { type: tool, start: p, end: p };
  }
  redraw();
});

canvas.addEventListener('pointermove', (ev) => {
  if (!draft) return;
  const p = stagePos(ev);
  if (draft.type === 'line') {
    draft.points.push(p);
  } else {
    draft.end = p;
  }
  redraw();
});

canvas.addEventListener('pointerup', () => {
  if (!draft) return;
  const completedDraft = draft;
  draft = null;
  if (!roomClient) {
    redraw();
    return;
  }
  const shape = draftToShape(completedDraft);
  if (shape.type === 'line' && shape.points.length < 2) {
    redraw();
    return;
  }
  shape.id = generateRandomId(`s${Date.now().toString(36)}`, 5);
  shape.userId = userId;

  if (drawingStore.add(shape)) {
    redraw();
    roomClient.sendAdd(shape);
  }
});

canvas.addEventListener('pointercancel', () => {
  draft = null;
  redraw();
});

// ---------- 1つ戻し / 全消し ----------
undoBtn.addEventListener('click', () => {
  if (!roomClient) return;
  if (drawingStore.undo(userId)) {
    redraw();
    roomClient.sendUndo(userId);
  }
});

clearBtn.addEventListener('click', () => {
  if (!roomClient) return;
  if (drawingStore.clear(userId)) {
    redraw();
    roomClient.sendClear(userId);
  }
});

// ---------- 画面取り込み (getDisplayMedia) ----------
function stopCapture() {
  const prevStream = localStream;
  if (prevStream) {
    roomClient?.removeStream(prevStream);
    for (const track of prevStream.getTracks()) {
      track.stop();
    }
    localStream = null;
    clearVideoIfMatches(prevStream);
  }
  captureBtn.textContent = '画面を取り込む';
}

async function startCapture() {
  if (!roomClient || startingCapture) return;
  if (!navigator.mediaDevices?.getDisplayMedia) {
    setStatus('このブラウザは画面の取り込みに対応していません');
    return;
  }
  startingCapture = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia(
      buildDisplayMediaConstraints(VIDEO_MAX_FPS),
    );
  } catch {
    setStatus('画面の取り込みがキャンセルされました');
    startingCapture = false;
    return;
  }
  startingCapture = false;

  // 以前の取り込みが残っていれば removeStream してから差し替える
  if (localStream) {
    stopCapture();
  }

  localStream = stream;
  video.srcObject = localStream;
  captureBtn.textContent = '取り込みを止める';
  setStatus('画面を取り込み中です。他の参加者へ映像を送ります');

  const vTrack = localStream.getVideoTracks()[0];
  if (vTrack) {
    vTrack.addEventListener('ended', () => {
      if (localStream === stream) {
        stopCapture();
        setStatus('取り込み元の窓が閉じられたため取り込みが終わりました。もう一度押すと取り込み直せます');
      }
    });

    const applyResult = await applyVideoTrackFrameRateLimit(vTrack, VIDEO_MAX_FPS);
    if (!applyResult.applied && applyResult.error) {
      console.warn(
        '[capture] applyConstraints failed, continuing with browser default frameRate:',
        applyResult.error,
      );
    }
  }

  if (localStream !== stream) {
    return;
  }

  await roomClient.addStream(localStream);
}

captureBtn.addEventListener('click', () => {
  if (!roomClient) return;
  if (localStream) {
    stopCapture();
    setStatus('取り込みを止めました');
  } else {
    startCapture();
  }
});

// ---------- 映像の縦横比追従 ----------
function syncVideoAspectRatio() {
  if (video.videoWidth && video.videoHeight) {
    stageAR = video.videoWidth / video.videoHeight;
    fitCanvas();

// ---------- 起動時：合言葉ゲート表示・sessionStorage 復元 ----------
gateRoomInfo.textContent = `部屋 ID: ${roomId}`;
setStatus('合言葉の入力待ちです');
updatePeerCount();
gateDialog.showModal();

const savedPassphrase = getSavedPassphrase(window.sessionStorage);
if (savedPassphrase) {
  passphraseInput.value = savedPassphrase;
  attemptJoin(savedPassphrase, { fromSaved: true });
}
  }
}

video.addEventListener('loadedmetadata', syncVideoAspectRatio);
video.addEventListener('resize', syncVideoAspectRatio);

fitCanvas();

// ---------- 起動時：合言葉ゲート表示・sessionStorage 復元 ----------
gateRoomInfo.textContent = `部屋 ID: ${roomId}`;
setStatus('合言葉の入力待ちです');
updatePeerCount();
gateDialog.showModal();

const savedPassphrase = getSavedPassphrase(window.sessionStorage);
if (savedPassphrase) {
  passphraseInput.value = savedPassphrase;
  attemptJoin(savedPassphrase, { fromSaved: true });
}
