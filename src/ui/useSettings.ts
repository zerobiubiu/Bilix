import { useSyncExternalStore } from 'react'
import {
  getSettings,
  subscribeSettings,
  type BilixSettings,
} from '../core/storage/settings'

function subscribe(onChange: () => void): () => void {
  return subscribeSettings(() => onChange())
}

export function useBilixSettings(): BilixSettings {
  return useSyncExternalStore(subscribe, getSettings, getSettings)
}
