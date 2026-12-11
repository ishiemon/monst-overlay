export const APP_ID = 'monst-overlay-route-draw-v1';

// ICE サーバー設定（差し替え可能な定数）。
// undefined の場合は Trystero の既定 ICE 設定（公開 STUN 等）をそのまま使う。
// TURN サーバーを追加する場合は { iceServers: [{ urls: '...', username: '...', credential: '...' }] } を指定する。
export const ICE_CONFIG = undefined;

export const PRESET_COLORS = [
  '#ff5252',
  '#448aff',
  '#ffd740',
  '#69f0ae',
  '#ff4081',
  '#ffffff',
];

export const PRESET_COLOR_LABELS = {
  '#ff5252': '赤',
  '#448aff': '青',
  '#ffd740': '黄',
  '#69f0ae': '緑',
  '#ff4081': 'ピンク',
  '#ffffff': '白',
};

export const DEFAULT_COLOR = '#ff5252';
export const LINE_WIDTH = 0.006;
export const DEFAULT_STAGE_AR = 9 / 16;
export const USER_ID_STORAGE_KEY = 'monstOverlayUserId';
