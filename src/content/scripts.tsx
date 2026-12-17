import { BiliApiClient } from '../core/api/client'
import { createBridgeClient, type BiliBridgeClient } from '../core/bridge/isolatedClient'
import { FeatureRuntime } from '../core/runtime/featureRegistry'
import { initSettings } from '../core/storage/settings'
import { playerBarFeature } from '../features/player-bar'
import { toolboxFeature } from '../features/toolbox'

/**
 * Extension.js content_script entrypoint. 返回清理函数供 HMR/teardown 调用。
 */
export default function initial() {
  let runtime: FeatureRuntime | null = null
  let bridge: BiliBridgeClient | null = null
  let stopped = false

  const boot = async () => {
    try {
      await initSettings()
      if (stopped) return
      bridge = createBridgeClient()
      runtime = new FeatureRuntime({
        bridge,
        api: new BiliApiClient(),
        features: [playerBarFeature, toolboxFeature],
      })
      runtime.start()
    } catch (error) {
      console.warn('[Bilix] 初始化失败', error)
    }
  }

  void boot()

  return () => {
    stopped = true
    runtime?.stop()
    runtime = null
    bridge?.dispose()
    bridge = null
  }
}
