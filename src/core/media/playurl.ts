import { isPlainObject, readNumber, readPositiveInt, readString } from '../utils/guards'

export type VideoCodecKind = 'AVC' | 'HEVC' | 'AV1' | 'OTHER'
export type AudioKind = 'standard' | 'dolby' | 'flac'

export interface SegmentBaseInfo {
  initialization: string
  indexRange: string
}

export interface PgcAccessMeta {
  isPreview: boolean
  playCheck: string | null
  loggedIn: boolean
  vip: boolean
}

export interface MediaTrack {
  id: number
  codec: string
  codecs: string
  codecKind: VideoCodecKind | 'AUDIO' | 'DIRECT' | 'OTHER'
  audioKind?: AudioKind
  bandwidth: number
  width: number
  height: number
  frameRate: number
  mimeType: string
  baseUrl: string
  backupUrls: string[]
  segmentBase: SegmentBaseInfo | null
}

export interface QualityOption {
  qn: number
  label: string
  shortLabel: string
  superscript: string
  codecs: string[]
  canWatchReason: number
  limitWatchReason: number
  disabled: boolean
  disabledReason: string
}

export interface PlayUrlData {
  quality: number
  timelength: number
  acceptQuality: number[]
  acceptDescription: string[]
  qualityOptions: QualityOption[]
  videoTracks: MediaTrack[]
  audioTracks: MediaTrack[]
  durlTracks: MediaTrack[]
  hasDash: boolean
  pgc?: PgcAccessMeta
}

const QUALITY_LABEL_MAP: Record<number, string> = {
  5: '240P 极速',
  6: '240P 极速',
  16: '360P 流畅',
  32: '480P 标清',
  64: '720P 准高清',
  74: '720P60 高清',
  80: '1080P 高清',
  100: '智能',
  112: '1080P 高码率',
  116: '1080P60 高帧率',
  120: '4K 超高清',
  125: 'HDR 真彩',
  126: '杜比视界',
  127: '8K 超高清',
  129: '8K 高码率',
}

function normalizeMediaUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!value) return null
  const candidate = value.startsWith('//')
    ? `https:${value}`
    : value.replace(/^http:\/\//i, 'https://')
  try {
    const url = new URL(candidate)
    if (url.protocol !== 'https:') return null
    return url.toString()
  } catch {
    return null
  }
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (trimmed) out.push(trimmed)
  }
  return out
}

function parseByteRangeValue(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  const match = /^(\d+)-(\d+)$/.exec(value)
  if (!match) return null
  const start = Number(match[1])
  const end = Number(match[2])
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return null
  return `${start}-${end}`
}

function parseSegmentBase(raw: Record<string, unknown>): SegmentBaseInfo | null {
  const candidate = raw.SegmentBase ?? raw.segment_base ?? raw.segmentBase
  if (!isPlainObject(candidate)) return null
  const initialization = parseByteRangeValue(
    candidate.Initialization ?? candidate.initialization,
  )
  const indexRange = parseByteRangeValue(candidate.indexRange ?? candidate.index_range)
  if (!initialization || !indexRange) return null
  return { initialization, indexRange }
}

function readUrlList(raw: Record<string, unknown>): { baseUrl: string; backupUrls: string[] } | null {
  const baseUrl = normalizeMediaUrl(raw.baseUrl ?? raw.base_url ?? raw.url)
  if (!baseUrl) return null
  const backupsRaw = raw.backupUrl ?? raw.backup_url ?? raw.backupUrls ?? raw.backup_urls
  const backupUrls: string[] = []
  if (Array.isArray(backupsRaw)) {
    for (const item of backupsRaw) {
      const normalized = normalizeMediaUrl(item)
      if (normalized && normalized !== baseUrl && !backupUrls.includes(normalized)) {
        backupUrls.push(normalized)
      }
    }
  }
  return { baseUrl, backupUrls }
}

function parseCodecKind(codecid: number, codecs: string): VideoCodecKind {
  if (codecid === 7) return 'AVC'
  if (codecid === 12) return 'HEVC'
  if (codecid === 13) return 'AV1'
  const lower = codecs.toLowerCase()
  if (lower.startsWith('avc1') || lower.startsWith('avc3')) return 'AVC'
  if (lower.startsWith('hev1') || lower.startsWith('hvc1')) return 'HEVC'
  if (lower.startsWith('av01')) return 'AV1'
  return 'OTHER'
}

function parseVideoTrack(raw: unknown): MediaTrack | null {
  if (!isPlainObject(raw)) return null
  const urls = readUrlList(raw)
  if (!urls) return null
  const id = readPositiveInt(raw, 'id') ?? 0
  if (!id) return null
  const codecs = readString(raw, 'codecs') ?? readString(raw, 'mimeType') ?? ''
  const codecid = readNumber(raw, 'codecid') ?? 0
  const mimeType = readString(raw, 'mimeType') ?? readString(raw, 'mime_type') ?? ''
  const codec = codecs || mimeType || `codecid-${codecid}`
  return {
    id,
    codec,
    codecs,
    codecKind: parseCodecKind(codecid, codecs),
    bandwidth: readNumber(raw, 'bandwidth') ?? readNumber(raw, 'band_width') ?? 0,
    width: readNumber(raw, 'width') ?? readNumber(raw, 'frame_width') ?? 0,
    height: readNumber(raw, 'height') ?? readNumber(raw, 'frame_height') ?? 0,
    frameRate: readNumber(raw, 'frameRate') ?? readNumber(raw, 'frame_rate') ?? 0,
    mimeType,
    baseUrl: urls.baseUrl,
    backupUrls: urls.backupUrls,
    segmentBase: parseSegmentBase(raw),
  }
}

function parseAudioTrack(raw: unknown, audioKind: AudioKind): MediaTrack | null {
  if (!isPlainObject(raw)) return null
  const urls = readUrlList(raw)
  if (!urls) return null
  const id = readPositiveInt(raw, 'id') ?? 0
  const codecs = readString(raw, 'codecs') ?? readString(raw, 'codec') ?? ''
  const mimeType = readString(raw, 'mimeType') ?? ''
  const codec = codecs || mimeType || `audio-${id || audioKind}`
  return {
    id: id || (audioKind === 'dolby' ? 30250 : audioKind === 'flac' ? 30251 : 0),
    codec,
    codecs,
    codecKind: 'AUDIO',
    audioKind,
    bandwidth: readNumber(raw, 'bandwidth') ?? readNumber(raw, 'band_width') ?? 0,
    width: 0,
    height: 0,
    frameRate: 0,
    mimeType,
    baseUrl: urls.baseUrl,
    backupUrls: urls.backupUrls,
    segmentBase: parseSegmentBase(raw),
  }
}

function collectAudioTracks(raw: unknown, audioKind: AudioKind): MediaTrack[] {
  const out: MediaTrack[] = []
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const track = parseAudioTrack(item, audioKind)
      if (track) out.push(track)
    }
    return out
  }
  if (!isPlainObject(raw)) return out
  const nested = raw.audio
  if (Array.isArray(nested)) {
    for (const item of nested) {
      const track = parseAudioTrack(item, audioKind)
      if (track) out.push(track)
    }
  } else if (isPlainObject(nested)) {
    const track = parseAudioTrack(nested, audioKind)
    if (track) out.push(track)
  } else {
    const direct = parseAudioTrack(raw, audioKind)
    if (direct) out.push(direct)
  }
  return out
}

function parseDurlTrack(raw: unknown): MediaTrack | null {
  if (!isPlainObject(raw)) return null
  const urls = readUrlList(raw)
  if (!urls) return null
  const order = readPositiveInt(raw, 'order') ?? 0
  return {
    id: order,
    codec: 'durl',
    codecs: 'durl',
    codecKind: 'DIRECT',
    bandwidth: 0,
    width: 0,
    height: 0,
    frameRate: 0,
    mimeType: 'video/mp4',
    baseUrl: urls.baseUrl,
    backupUrls: urls.backupUrls,
    segmentBase: null,
  }
}

function qualityLabel(qn: number, dataLabel?: string): string {
  const trimmed = dataLabel?.trim()
  if (trimmed) return trimmed
  return QUALITY_LABEL_MAP[qn] ?? `清晰度 ${qn}`
}

function shortQualityLabel(qn: number, label: string): string {
  const match = /^(\d+P(?:\+)?(?:\s?\d+fps)?|4K|8K|HDR|杜比视界|智能)/i.exec(label)
  if (match?.[1]) return match[1]
  return QUALITY_LABEL_MAP[qn]?.split(' ')[0] ?? `${qn}`
}

function parseQualityOptions(
  raw: Record<string, unknown>,
  acceptQuality: number[],
  acceptDescription: string[],
  videoTracks: MediaTrack[],
): QualityOption[] {
  const formats = Array.isArray(raw.support_formats)
    ? raw.support_formats.filter(isPlainObject)
    : []
  const byQuality = new Map<number, QualityOption>()

  const addOption = (option: QualityOption) => {
    if (!byQuality.has(option.qn)) byQuality.set(option.qn, option)
  }

  formats.forEach((format, index) => {
    const qn = readPositiveInt(format, 'quality') ?? 0
    if (!qn) return
    const description =
      readString(format, 'new_description') ??
      readString(format, 'display_desc') ??
      acceptDescription[index] ??
      ''
    const label = qualityLabel(qn, description)
    const shortLabel =
      readString(format, 'display_desc')?.trim() || shortQualityLabel(qn, label)
    const superscript = readString(format, 'superscript')?.trim() || ''
    const canWatchReason = readNumber(format, 'can_watch_qn_reason') ?? 0
    const limitWatchReason = readNumber(format, 'limit_watch_reason') ?? 0
    const disabled = canWatchReason !== 0 || limitWatchReason !== 0
    const reasonParts: string[] = []
    if (canWatchReason !== 0) reasonParts.push(`观看权限码 ${canWatchReason}`)
    if (limitWatchReason !== 0) reasonParts.push(`限制码 ${limitWatchReason}`)
    addOption({
      qn,
      label,
      shortLabel,
      superscript,
      codecs: readStringArray(format.codecs),
      canWatchReason,
      limitWatchReason,
      disabled,
      disabledReason: disabled
        ? `当前账号暂不可用（${reasonParts.join(' / ') || '权限受限'}）`
        : '',
    })
  })

  acceptQuality.forEach((qn, index) => {
    if (byQuality.has(qn)) return
    const label = qualityLabel(qn, acceptDescription[index])
    addOption({
      qn,
      label,
      shortLabel: shortQualityLabel(qn, label),
      superscript: '',
      codecs: [],
      canWatchReason: 0,
      limitWatchReason: 0,
      disabled: false,
      disabledReason: '',
    })
  })

  if (byQuality.size === 0) {
    const seen = new Set<number>()
    for (const track of videoTracks) {
      if (seen.has(track.id)) continue
      seen.add(track.id)
      const label = qualityLabel(track.id)
      addOption({
        qn: track.id,
        label,
        shortLabel: shortQualityLabel(track.id, label),
        superscript: '',
        codecs: [],
        canWatchReason: 0,
        limitWatchReason: 0,
        disabled: false,
        disabledReason: '',
      })
    }
  }

  const ordered: QualityOption[] = []
  const pushed = new Set<number>()
  for (const format of formats) {
    const qn = readPositiveInt(format, 'quality') ?? 0
    if (!qn || pushed.has(qn)) continue
    const option = byQuality.get(qn)
    if (!option) continue
    pushed.add(qn)
    ordered.push(option)
  }
  for (const qn of acceptQuality) {
    if (pushed.has(qn)) continue
    const option = byQuality.get(qn)
    if (!option) continue
    pushed.add(qn)
    ordered.push(option)
  }
  for (const option of byQuality.values()) {
    if (!pushed.has(option.qn)) ordered.push(option)
  }
  return ordered
}

export function parsePlayUrlResponse(raw: unknown): PlayUrlData {
  if (!isPlainObject(raw)) throw new Error('playurl 响应格式异常')
  const acceptQuality = Array.isArray(raw.accept_quality)
    ? raw.accept_quality
        .map((item) => Number(item))
        .filter((item) => Number.isInteger(item) && item > 0)
    : []
  const acceptDescription = Array.isArray(raw.accept_description)
    ? raw.accept_description.map((item) => String(item ?? ''))
    : []

  const videoTracks: MediaTrack[] = []
  const audioTracks: MediaTrack[] = []
  const dash = isPlainObject(raw.dash) ? raw.dash : null
  if (dash) {
    if (Array.isArray(dash.video)) {
      for (const item of dash.video) {
        const track = parseVideoTrack(item)
        if (track) videoTracks.push(track)
      }
    }
    if (Array.isArray(dash.audio)) {
      for (const item of dash.audio) {
        const track = parseAudioTrack(item, 'standard')
        if (track) audioTracks.push(track)
      }
    }
    if (dash.dolby !== undefined) audioTracks.push(...collectAudioTracks(dash.dolby, 'dolby'))
    if (dash.flac !== undefined) audioTracks.push(...collectAudioTracks(dash.flac, 'flac'))
  }

  const durlTracks: MediaTrack[] = []
  if (Array.isArray(raw.durl)) {
    for (const item of raw.durl) {
      const track = parseDurlTrack(item)
      if (track) durlTracks.push(track)
    }
  }

  const quality = readPositiveInt(raw, 'quality') ?? 0
  const timelength = Math.max(0, readNumber(raw, 'timelength') ?? 0)
  const qualityOptions = parseQualityOptions(raw, acceptQuality, acceptDescription, videoTracks)

  return {
    quality,
    timelength,
    acceptQuality,
    acceptDescription,
    qualityOptions,
    videoTracks,
    audioTracks,
    durlTracks,
    hasDash: videoTracks.length > 0 || audioTracks.length > 0,
  }
}

function readBooleanFlag(value: unknown): boolean {
  return value === true || value === 1 || value === '1'
}

function unwrapPgcResult(raw: unknown): Record<string, unknown> {
  if (!isPlainObject(raw)) throw new Error('pgc playurl 响应格式异常')
  if (isPlainObject(raw.result)) return raw.result
  if (isPlainObject(raw.data)) {
    if (isPlainObject(raw.data.result)) return raw.data.result
    if (isPlainObject(raw.data.video_info) || isPlainObject(raw.data.dash)) return raw.data
  }
  return raw
}

export function parsePgcPlayUrlResponse(raw: unknown): PlayUrlData {
  const result = unwrapPgcResult(raw)
  const videoInfo = isPlainObject(result.video_info) ? result.video_info : result
  const candidate: Record<string, unknown> = { ...videoInfo }
  if (candidate.durl === undefined) {
    candidate.durl = videoInfo.durl ?? videoInfo.durls ?? result.durl ?? result.durls
  }
  const parsed = parsePlayUrlResponse(candidate)

  const business = isPlainObject(result.play_view_business_info)
    ? result.play_view_business_info
    : null
  const userStatus = business && isPlainObject(business.user_status) ? business.user_status : null
  const vipInfo =
    (business && isPlainObject(business.vip_info) ? business.vip_info : null) ??
    (isPlainObject(result.vip_info) ? result.vip_info : null)
  const loggedIn = userStatus ? readBooleanFlag(userStatus.is_login) : false
  const vip = vipInfo ? readBooleanFlag(vipInfo.real_vip) : false
  const playCheckRaw = result.play_check ?? videoInfo.play_check
  let playCheck: string | null = null
  if (typeof playCheckRaw === 'string') playCheck = playCheckRaw
  else if (isPlainObject(playCheckRaw)) {
    playCheck = readString(playCheckRaw, 'play_detail') ?? readString(playCheckRaw, 'play_check') ?? null
  }
  const isPreview =
    readBooleanFlag(videoInfo.is_preview) || readBooleanFlag(result.is_preview)

  const formatsSource = Array.isArray(videoInfo.support_formats)
    ? videoInfo.support_formats
    : Array.isArray(result.support_formats)
      ? result.support_formats
      : []
  const accessByQn = new Map<number, { needLogin: boolean; needVip: boolean }>()
  for (const item of formatsSource) {
    if (!isPlainObject(item)) continue
    const qn = readPositiveInt(item, 'quality')
    if (!qn) continue
    accessByQn.set(qn, {
      needLogin: readBooleanFlag(item.need_login),
      needVip: readBooleanFlag(item.need_vip),
    })
  }
  const qualityOptions = parsed.qualityOptions.map((option) => {
    const access = accessByQn.get(option.qn)
    if (!access || option.disabled) return option
    if (access.needLogin && !loggedIn) {
      return { ...option, disabled: true, disabledReason: '需要登录后可用' }
    }
    if (access.needVip && !vip) {
      return { ...option, disabled: true, disabledReason: '需要大会员后可用' }
    }
    return option
  })

  return {
    ...parsed,
    qualityOptions,
    pgc: { isPreview, playCheck, loggedIn, vip },
  }
}

export function codecKindLabel(kind: MediaTrack['codecKind']): string {
  switch (kind) {
    case 'AVC':
      return 'AVC/H.264'
    case 'HEVC':
      return 'HEVC/H.265'
    case 'AV1':
      return 'AV1'
    case 'AUDIO':
      return '音频'
    case 'DIRECT':
      return '单文件'
    default:
      return '未知编码'
  }
}

export function audioKindLabel(kind: AudioKind | undefined): string {
  if (kind === 'dolby') return '杜比音轨'
  if (kind === 'flac') return 'Hi-Res 无损'
  return '常规音轨'
}

function codecPreference(kind: MediaTrack['codecKind']): number {
  if (kind === 'AVC') return 0
  if (kind === 'HEVC') return 1
  if (kind === 'AV1') return 2
  return 3
}

export function selectBestVideoTrack(
  tracks: readonly MediaTrack[],
  preferred: VideoCodecKind = 'AVC',
): MediaTrack | null {
  if (tracks.length === 0) return null
  const sorted = [...tracks].sort((a, b) => {
    const preferA = a.codecKind === preferred ? -1 : 0
    const preferB = b.codecKind === preferred ? -1 : 0
    if (preferA !== preferB) return preferA - preferB
    const codecDelta = codecPreference(a.codecKind) - codecPreference(b.codecKind)
    if (codecDelta !== 0) return codecDelta
    return b.bandwidth - a.bandwidth
  })
  return sorted[0] ?? null
}

export function selectBestAudioTrack(tracks: readonly MediaTrack[]): MediaTrack | null {
  if (tracks.length === 0) return null
  const standard = tracks.filter((track) => (track.audioKind ?? 'standard') === 'standard')
  const pool = standard.length > 0 ? standard : [...tracks]
  const sorted = [...pool].sort((a, b) => {
    const aAac = a.codec.toLowerCase().startsWith('mp4a') ? 0 : 1
    const bAac = b.codec.toLowerCase().startsWith('mp4a') ? 0 : 1
    if (aAac !== bAac) return aAac - bAac
    return b.bandwidth - a.bandwidth
  })
  return sorted[0] ?? null
}

export function selectTracksForQuality(
  data: PlayUrlData,
  qn: number,
): { video: MediaTrack; audio: MediaTrack | null } | null {
  const matched = data.videoTracks.filter((track) => track.id === qn)
  if (matched.length === 0) return null
  const video = selectBestVideoTrack(matched)
  if (!video) return null
  return { video, audio: selectBestAudioTrack(data.audioTracks) }
}

export function qualityOptionFor(data: PlayUrlData, qn: number): QualityOption | null {
  return data.qualityOptions.find((option) => option.qn === qn) ?? null
}

export function qualityLabelFor(data: PlayUrlData, qn: number): string {
  return qualityOptionFor(data, qn)?.label ?? qualityLabel(qn)
}

export function hasTrackSegmentBase(track: MediaTrack | null | undefined): boolean {
  return Boolean(track?.segmentBase)
}

export function listAvailableVideoQualities(data: PlayUrlData): string[] {
  const ids = [...new Set(data.videoTracks.map((track) => track.id))].sort((a, b) => b - a)
  return ids.map((id) => qualityLabelFor(data, id))
}
