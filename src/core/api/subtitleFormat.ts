export type SubtitleFormat = 'SRT' | 'VTT' | 'TXT' | 'JSON'

export interface SubtitleCue {
  from: number
  to: number
  content: string
}

export interface SubtitleVideoMeta {
  bvid: string
  aid: number
  cid: number
  page: number
  title: string
}

export interface SubtitleTrackMeta {
  lan: string
  lanDoc: string
  source: string
}

export function parserSubtitleCues(input: unknown): SubtitleCue[] {
  let body: unknown[] = []
  if (Array.isArray(input)) {
    body = input
  } else if (input && typeof input === 'object' && 'body' in input && Array.isArray(input.body)) {
    body = input.body
  }

  const cues: SubtitleCue[] = []
  const seen = new Set<string>()
  for (const item of body) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const from = Number(record.from)
    const to = Number(record.to)
    const content = typeof record.content === 'string' ? record.content.replace(/\r\n?/g, '\n').trim() : ''
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to < from || !content) continue
    const key = `${from}|${to}|${content}`
    if (seen.has(key)) continue
    seen.add(key)
    cues.push({ from, to, content })
  }
  cues.sort((a, b) => a.from - b.from || a.to - b.to)
  return cues
}

function pad(num: number, width = 2): string {
  return String(num).padStart(width, '0')
}

export function formatSubtitleTimestamp(seconds: number, separator: ',' | '.'): string {
  const totalMs = Math.max(0, Math.round(seconds * 1000))
  const hours = Math.floor(totalMs / 3_600_000)
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000)
  const secs = Math.floor((totalMs % 60_000) / 1000)
  const ms = totalMs % 1000
  return `${pad(hours)}:${pad(minutes)}:${pad(secs)}${separator}${pad(ms, 3)}`
}

export function formatSubtitles(
  cues: SubtitleCue[],
  format: SubtitleFormat,
  video: SubtitleVideoMeta,
  track: SubtitleTrackMeta,
): string {
  if (format === 'SRT') {
    return cues
      .map(
        (cue, index) =>
          `${index + 1}\n${formatSubtitleTimestamp(cue.from, ',')} --> ${formatSubtitleTimestamp(cue.to, ',')}\n${cue.content}\n`,
      )
      .join('\n')
  }
  if (format === 'VTT') {
    const blocks = cues.map(
      (cue) =>
        `${formatSubtitleTimestamp(cue.from, '.')} --> ${formatSubtitleTimestamp(cue.to, '.')}\n${cue.content}\n`,
    )
    return `WEBVTT\n\n${blocks.join('\n')}`
  }
  if (format === 'TXT') {
    return `${cues.map((cue) => cue.content).join('\n')}\n`
  }
  return `${JSON.stringify(
    {
      video,
      track: {
        lan: track.lan,
        lanDoc: track.lanDoc,
        source: track.source,
      },
      generator: 'Bilix',
      body: cues.map((cue) => ({ from: cue.from, to: cue.to, content: cue.content })),
    },
    null,
    2,
  )}\n`
}

export function mimeForFormat(format: SubtitleFormat): string {
  switch (format) {
    case 'SRT':
      return 'application/x-subrip;charset=utf-8'
    case 'VTT':
      return 'text/vtt;charset=utf-8'
    case 'JSON':
      return 'application/json;charset=utf-8'
    default:
      return 'text/plain;charset=utf-8'
  }
}

export function extensionForFormat(format: SubtitleFormat): string {
  return format.toLowerCase()
}
