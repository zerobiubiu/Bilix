import type { SubtitleFormat } from '../api/subtitleFormat'

export type ThemePreference = 'auto' | 'light' | 'dark'
export type DownloadNamingMode = 'video' | 'collection'

export const COMMENTS_WIDTH_MIN = 280
export const COMMENTS_WIDTH_MAX = 560
export const COMMENTS_WIDTH_DEFAULT = 360
export const DOWNLOAD_THRESHOLD_MIN_MB = 50
export const DOWNLOAD_THRESHOLD_MAX_MB = 300
export const DOWNLOAD_THRESHOLD_DEFAULT_MB = 150

export interface LauncherPosition {
  x: number
  y: number
}

export interface BilixSettings {
  theme: ThemePreference
  launcherPosition: LauncherPosition | null
  subtitleFormat: SubtitleFormat
  filterPcdn: boolean
  commentsWidth: number
  downloadThresholdMb: number
  downloadNamingMode: DownloadNamingMode
}

export const DEFAULT_SETTINGS: BilixSettings = {
  theme: 'auto',
  launcherPosition: null,
  subtitleFormat: 'SRT',
  filterPcdn: true,
  commentsWidth: COMMENTS_WIDTH_DEFAULT,
  downloadThresholdMb: DOWNLOAD_THRESHOLD_DEFAULT_MB,
  downloadNamingMode: 'video',
}

const STORAGE_KEY = 'bilixSettings'
const listeners = new Set<(settings: BilixSettings) => void>()
let currentSettings: BilixSettings = { ...DEFAULT_SETTINGS }
let initialized = false
let storageListenerAttached = false

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'auto' || value === 'light' || value === 'dark'
}

function isSubtitleFormat(value: unknown): value is SubtitleFormat {
  return value === 'SRT' || value === 'VTT' || value === 'TXT' || value === 'JSON'
}

function isDownloadNamingMode(value: unknown): value is DownloadNamingMode {
  return value === 'video' || value === 'collection'
}

function sanitizeCommentsWidth(value: unknown): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return COMMENTS_WIDTH_DEFAULT
  return Math.min(COMMENTS_WIDTH_MAX, Math.max(COMMENTS_WIDTH_MIN, Math.round(numeric)))
}

function sanitizeDownloadThreshold(value: unknown): number {
  const numeric = Number(value)
  if (!Number.isFinite(numeric)) return DOWNLOAD_THRESHOLD_DEFAULT_MB
  return Math.min(
    DOWNLOAD_THRESHOLD_MAX_MB,
    Math.max(DOWNLOAD_THRESHOLD_MIN_MB, Math.round(numeric)),
  )
}

function sanitizeLauncherPosition(value: unknown): LauncherPosition | null {
  if (!value || typeof value !== 'object') return null
  const record = value as { x?: unknown; y?: unknown }
  if (
    typeof record.x !== 'number' ||
    typeof record.y !== 'number' ||
    !Number.isFinite(record.x) ||
    !Number.isFinite(record.y)
  ) {
    return null
  }
  return { x: Math.round(record.x), y: Math.round(record.y) }
}

export function sanitizeSettings(input: unknown): BilixSettings {
  if (!input || typeof input !== 'object') return { ...DEFAULT_SETTINGS }
  const theme = 'theme' in input && isThemePreference(input.theme) ? input.theme : DEFAULT_SETTINGS.theme
  const launcherPosition =
    'launcherPosition' in input
      ? sanitizeLauncherPosition(input.launcherPosition)
      : DEFAULT_SETTINGS.launcherPosition
  const subtitleFormat =
    'subtitleFormat' in input && isSubtitleFormat(input.subtitleFormat)
      ? input.subtitleFormat
      : DEFAULT_SETTINGS.subtitleFormat
  const filterPcdn =
    'filterPcdn' in input && typeof input.filterPcdn === 'boolean'
      ? input.filterPcdn
      : DEFAULT_SETTINGS.filterPcdn
  const commentsWidth =
    'commentsWidth' in input
      ? sanitizeCommentsWidth(input.commentsWidth)
      : DEFAULT_SETTINGS.commentsWidth
  const downloadThresholdMb =
    'downloadThresholdMb' in input
      ? sanitizeDownloadThreshold(input.downloadThresholdMb)
      : DEFAULT_SETTINGS.downloadThresholdMb
  const downloadNamingMode =
    'downloadNamingMode' in input && isDownloadNamingMode(input.downloadNamingMode)
      ? input.downloadNamingMode
      : DEFAULT_SETTINGS.downloadNamingMode
  return {
    theme,
    launcherPosition,
    subtitleFormat,
    filterPcdn,
    commentsWidth,
    downloadThresholdMb,
    downloadNamingMode,
  }
}

export function getSettings(): BilixSettings {
  return currentSettings
}

export function subscribeSettings(listener: (settings: BilixSettings) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function notifySettings(): void {
  for (const listener of listeners) {
    try {
      listener(currentSettings)
    } catch {
      // 单个设置订阅失败不影响其他订阅。
    }
  }
}

function storageGet(): Promise<Record<string, unknown>> {
  const { promise, resolve } = Promise.withResolvers<Record<string, unknown>>()
  try {
    chrome.storage.local.get(STORAGE_KEY, (items: Record<string, unknown>) => {
      const lastError = chrome.runtime.lastError
      if (lastError) {
        resolve({})
        return
      }
      resolve(items || {})
    })
  } catch {
    resolve({})
  }
  return promise
}

function storageSet(value: BilixSettings): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>()
  try {
    chrome.storage.local.set({ [STORAGE_KEY]: value }, () => {
      // 读取 lastError 以避免产生未处理错误日志。
      void chrome.runtime.lastError
      resolve()
    })
  } catch {
    resolve()
  }
  return promise
}

export async function initSettings(): Promise<BilixSettings> {
  if (initialized) return currentSettings
  const stored = await storageGet()
  currentSettings = sanitizeSettings(stored[STORAGE_KEY])
  initialized = true
  if (!storageListenerAttached && chrome.storage?.onChanged) {
    storageListenerAttached = true
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !(STORAGE_KEY in changes)) return
      const next = sanitizeSettings(changes[STORAGE_KEY]?.newValue)
      currentSettings = next
      notifySettings()
    })
  }
  notifySettings()
  return currentSettings
}

export async function updateSettings(patch: Partial<BilixSettings>): Promise<void> {
  const next = sanitizeSettings({ ...currentSettings, ...patch })
  currentSettings = next
  notifySettings()
  await storageSet(next)
}

export interface SettingsService {
  get(): BilixSettings
  update(patch: Partial<BilixSettings>): Promise<void>
  subscribe(listener: (settings: BilixSettings) => void): () => void
}

export const settingsStore: SettingsService = {
  get: getSettings,
  update: updateSettings,
  subscribe: subscribeSettings,
}
