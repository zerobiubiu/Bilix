export interface VideoStoryboard {
  images: string[]
  index: number[]
  pvdataUrl: string | null
  xLength: number
  yLength: number
  cellWidth: number
  cellHeight: number
}

export interface StoryboardFrame {
  url: string
  column: number
  row: number
  xLength: number
  yLength: number
  cellWidth: number
  cellHeight: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function readPositiveNumber(value: unknown): number | null {
  const numeric = Number(value)
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null
}

function normalizeImageUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('//')) return `https:${trimmed}`
  if (trimmed.startsWith('http://')) return `https://${trimmed.slice('http://'.length)}`
  return trimmed
}

/**
 * 解析 B 站 `/x/player/videoshot` 返回（兼容已解包 data 或原始 envelope）。
 * 任一关键字段不合法时返回 null，调用方回退到仅显示时间。
 */
export function parseVideoShotResponse(raw: unknown): VideoStoryboard | null {
  const record = isRecord(raw) && isRecord(raw.data) ? raw.data : raw
  if (!isRecord(record)) return null

  const imagesRaw = record.image
  if (!Array.isArray(imagesRaw)) return null
  const images = imagesRaw
    .filter((item): item is string => typeof item === 'string')
    .map(normalizeImageUrl)
    .filter(Boolean)
  if (images.length === 0) return null

  const indexRaw = record.index
  const index = Array.isArray(indexRaw)
    ? indexRaw.filter(
        (item): item is number =>
          typeof item === 'number' && Number.isFinite(item) && item >= 0,
      )
    : []
  const pvdataRaw = record.pvdata
  const pvdataUrl =
    typeof pvdataRaw === 'string' ? normalizeImageUrl(pvdataRaw) || null : null
  if (index.length === 0 && !pvdataUrl) return null

  const xLength = Math.max(1, Math.round(readPositiveNumber(record.img_x_len) ?? 10))
  const yLength = Math.max(1, Math.round(readPositiveNumber(record.img_y_len) ?? 10))
  const cellWidth = readPositiveNumber(record.img_x_size) ?? 160
  const cellHeight = readPositiveNumber(record.img_y_size) ?? 90

  return { images, index, pvdataUrl, xLength, yLength, cellWidth, cellHeight }
}

/**
 * 偶发 `index` 为空时，回退解析大端 uint16 时间点（与接口 index 布局一致）。
 */
export function parsePvDataIndex(buffer: ArrayBuffer): number[] {
  const view = new DataView(buffer)
  const result: number[] = []
  for (let offset = 0; offset + 2 <= buffer.byteLength; offset += 2) {
    result.push(view.getUint16(offset, false))
  }
  return result
}

/**
 * 按 B 站影片雪碧图约定（index 为分界时间点、shotIndex 为 1 基序号）定位帧。
 */
export function resolveStoryboardFrame(
  storyboard: VideoStoryboard,
  time: number,
): StoryboardFrame | null {
  const { images, index, xLength, yLength, cellWidth, cellHeight } = storyboard
  if (images.length === 0 || index.length === 0) return null

  let shotIndex = 1
  for (let cursor = index.length - 1; cursor > 0; cursor -= 1) {
    if (time >= index[cursor]!) {
      shotIndex = cursor
      break
    }
  }

  const cellsPerSheet = xLength * yLength
  const flatIndex = shotIndex - 1
  const sheetIndex = Math.floor(flatIndex / cellsPerSheet)
  const url = images[sheetIndex]
  if (!url) return null

  const cell = flatIndex % cellsPerSheet
  return {
    url,
    column: cell % xLength,
    row: Math.floor(cell / xLength),
    xLength,
    yLength,
    cellWidth,
    cellHeight,
  }
}
