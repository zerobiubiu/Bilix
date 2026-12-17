import { installMainBridgeHost } from '../core/bridge/mainHost'

/**
 * MAIN world content script：包装 history 并桥接 window.player 白名单调用。
 */
export default function initial() {
  return installMainBridgeHost()
}
