import { joinRoom } from 'trystero';
import { APP_ID, ICE_CONFIG } from './config.js';

/**
 * Trystero (Nostr 既定戦略) を使ったサーバーなし部屋通信クライアントを生成する。
 * @param {object} options
 * @param {string} options.roomId
 * @param {string} [options.appId]
 * @param {RTCConfiguration | undefined} [options.rtcConfig]
 * @param {object} [options.handlers]
 */
export function createRoomClient({
  roomId,
  appId = APP_ID,
  rtcConfig = ICE_CONFIG,
  handlers = {},
}) {
  const roomConfig = {
    appId,
    // ユーザーIDはアプリ側の sessionStorage で保持するため、Trystero の永続鍵は使わない。
    // 同一ブラウザの複数タブでも別ピアとして疎通確認できるようにする。
    identity: 'none',
  };
  if (rtcConfig) {
    roomConfig.rtcConfig = rtcConfig;
  }

  const room = joinRoom(roomConfig, roomId);

  const addAction = room.makeAction('add');
  const undoAction = room.makeAction('undo');
  const clearAction = room.makeAction('clear');
  const syncAction = room.makeAction('sync');

  addAction.onMessage((shape, context) => {
    handlers.onAdd?.(shape, context?.peerId);
  });

  undoAction.onMessage((payload, context) => {
    const senderUserId = payload?.userId;
    handlers.onUndo?.(senderUserId, context?.peerId);
  });

  clearAction.onMessage((payload, context) => {
    const senderUserId = payload?.userId;
    handlers.onClear?.(senderUserId, context?.peerId);
  });

  syncAction.onMessage((payload, context) => {
    const incomingShapes = Array.isArray(payload?.shapes) ? payload.shapes : [];
    handlers.onSync?.(incomingShapes, context?.peerId);
  });

  room.onPeerJoin((context) => {
    handlers.onPeerJoin?.(context.peerId, context);
  });

  room.onPeerLeave((context) => {
    handlers.onPeerLeave?.(context.peerId, context);
  });

  room.onPeerStream((stream, context) => {
    handlers.onPeerStream?.(stream, context.peerId, context);
  });

  room.onError((error) => {
    handlers.onError?.(error);
  });

  function safeSend(action, data, targetPeerId) {
    const options = targetPeerId ? { target: targetPeerId } : undefined;
    return action.send(data, options).catch((err) => {
      console.warn('[roomClient] send failed:', err);
    });
  }

  return {
    sendAdd(shape, targetPeerId) {
      return safeSend(addAction, shape, targetPeerId);
    },
    sendUndo(userId, targetPeerId) {
      return safeSend(undoAction, { userId }, targetPeerId);
    },
    sendClear(userId, targetPeerId) {
      return safeSend(clearAction, { userId }, targetPeerId);
    },
    sendSync(shapes, targetPeerId) {
      return safeSend(syncAction, { shapes }, targetPeerId);
    },
    addStream(stream, targetPeerId) {
      const options = targetPeerId ? { target: targetPeerId } : undefined;
      return room.addStream(stream, options).catch((err) => {
        console.warn('[roomClient] addStream failed:', err);
      });
    },
    removeStream(stream, targetPeerId) {
      try {
        const options = targetPeerId ? { target: targetPeerId } : undefined;
        room.removeStream(stream, options);
      } catch (err) {
        console.warn('[roomClient] removeStream failed:', err);
      }
    },
    getPeerCount() {
      return Object.keys(room.getPeers()).length + 1;
    },
    leave() {
      return room.leave().catch((err) => {
        console.warn('[roomClient] leave failed:', err);
      });
    },
  };
}
