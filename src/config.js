export const APP_ID = 'monst-overlay-route-draw-v1';

// TURN 発行所（Cloudflare Workers）の /issue エンドポイント URL。
// デプロイ後に実際の Worker URL（例: https://monst-turn-issuer.<subdomain>.workers.dev/issue）へ差し替える定数。
export const CREDENTIALS_ENDPOINT_PLACEHOLDER = 'https://YOUR-WORKER-SUBDOMAIN.workers.dev/issue';
export const CREDENTIALS_ENDPOINT = 'https://monst-turn-issuer.ishiemon0327.workers.dev/issue';

// ICE サーバー設定（静的既定値。実行時は発行所から取得した iceServers を rtcConfig 経由で渡す）。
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
// 画面共有映像の最大フレームレート（盤面相談中心のため解像度はネイティブのまま FPS 上限のみ抑える）
export const VIDEO_MAX_FPS = 15;
export const USER_ID_STORAGE_KEY = 'monstOverlayUserId';
export const PASSPHRASE_STORAGE_KEY = 'monstOverlayPassphrase';
