export interface SidxReference {
  index: number
  referenceType: number
  referencedSize: number
  subsegmentDuration: number
  startsWithSap: boolean
  sapType: number
  sapDeltaTime: number
  /** 按 ISO-BMFF sidx 时间轴计算的分片起止秒数（含 earliest_presentation_time）。 */
  startTime: number
  endTime: number
  /** 媒体文件中的绝对字节范围（含端点）。 */
  startByte: number
  endByte: number
}

export interface SidxInfo {
  version: 0 | 1
  referenceId: number
  timescale: number
  earliestPresentationTime: number
  firstOffset: number
  referenceCount: number
  anchorByte: number
  references: SidxReference[]
}

export interface SliceAlignOptions {
  /**
   * 允许关键帧起点略晚于请求起点的容差（秒）。
   * 默认 0 严格向后对齐；B 站 sidx 的分片边界相对播放器时间有约 0.021s 偏移，
   * 真实下载时传入 0.25 可避免多下载整个 5 秒分片。
   */
  sapToleranceSec?: number
}

export interface SliceAlignment {
  firstRefIndex: number
  lastRefIndex: number
  requestedStart: number
  requestedEnd: number
  /** 对齐后的实际起始时间（取首个关键帧分片起点）。 */
  startTime: number
  /** 实际重封装窗口的结束时间（不超过请求结束时间与所选分片覆盖末端）。 */
  endTime: number
  /** 所选分片表覆盖的原始结束时间。 */
  coveredEndTime: number
  startByte: number
  endByte: number
  totalBytes: number
}

export interface SlicePlan {
  video: SliceAlignment
  audio: SliceAlignment | null
  windowStart: number
  windowEnd: number
  duration: number
}

function readU32(data: Uint8Array, offset: number): number {
  return new DataView(data.buffer, data.byteOffset + offset, 4).getUint32(0)
}

function readU64(data: Uint8Array, offset: number): number {
  const value = new DataView(data.buffer, data.byteOffset + offset, 8).getBigUint64(0)
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('sidx 64 位字段超出安全整数范围')
  }
  return Number(value)
}

function readFourCC(data: Uint8Array, offset: number): string {
  return String.fromCharCode(
    data[offset] ?? 0,
    data[offset + 1] ?? 0,
    data[offset + 2] ?? 0,
    data[offset + 3] ?? 0,
  )
}

export function parseSidxBox(bytes: Uint8Array, indexRangeEndByte: number): SidxInfo {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 8) {
    throw new Error('sidx 数据为空或过短')
  }
  if (!Number.isSafeInteger(indexRangeEndByte) || indexRangeEndByte < 0) {
    throw new Error('indexRange 结束字节无效')
  }

  let offset = 0
  let sidxPayload: Uint8Array | null = null
  while (offset + 8 <= bytes.byteLength) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8)
    let size = view.getUint32(0)
    const type = readFourCC(bytes, offset + 4)
    let headerSize = 8
    if (size === 1) {
      if (offset + 16 > bytes.byteLength) throw new Error('sidx 扩展盒头不完整')
      size = readU64(bytes, offset + 8)
      headerSize = 16
    } else if (size === 0) {
      size = bytes.byteLength - offset
    }
    if (size < headerSize || offset + size > bytes.byteLength) {
      throw new Error(`indexRange 中 ${type} 盒长度无效`)
    }
    if (type === 'sidx') {
      sidxPayload = bytes.subarray(offset + headerSize, offset + size)
      break
    }
    offset += size
  }
  if (!sidxPayload) throw new Error('indexRange 中未找到 sidx 盒')

  const payload = sidxPayload
  if (payload.byteLength < 20) throw new Error('sidx 盒内容不完整')
  const versionRaw = payload[0] ?? 0
  if (versionRaw !== 0 && versionRaw !== 1) {
    throw new Error(`不支持的 sidx 版本：${versionRaw}`)
  }
  const version: 0 | 1 = versionRaw
  const referenceId = readU32(payload, 4)
  const timescale = readU32(payload, 8)
  if (timescale === 0) throw new Error('sidx timescale 无效')

  let earliestPresentationTime: number
  let firstOffset: number
  let cursor: number
  if (version === 0) {
    if (payload.byteLength < 24) throw new Error('sidx v0 盒内容不完整')
    earliestPresentationTime = readU32(payload, 12)
    firstOffset = readU32(payload, 16)
    cursor = 22
  } else {
    if (payload.byteLength < 32) throw new Error('sidx v1 盒内容不完整')
    earliestPresentationTime = readU64(payload, 12)
    firstOffset = readU64(payload, 20)
    cursor = 30
  }
  const referenceCount = new DataView(
    payload.buffer,
    payload.byteOffset + cursor,
    2,
  ).getUint16(0)
  cursor += 2
  if (referenceCount <= 0) throw new Error('sidx 未包含任何分片索引')
  if (cursor + referenceCount * 12 > payload.byteLength) {
    throw new Error('sidx 分片索引长度与 reference_count 不一致')
  }

  const anchorByte = indexRangeEndByte + 1 + firstOffset
  if (!Number.isSafeInteger(anchorByte) || anchorByte < 0) {
    throw new Error('sidx 媒体起始字节无效')
  }

  const references: SidxReference[] = []
  let cumulativeTicks = 0
  let cumulativeBytes = 0
  for (let i = 0; i < referenceCount; i += 1) {
    const base = cursor + i * 12
    const word0 = readU32(payload, base)
    const durationTicks = readU32(payload, base + 4)
    const word2 = readU32(payload, base + 8)
    const referenceType = word0 >>> 31
    const referencedSize = word0 & 0x7fffffff
    const startsWithSap = word2 >>> 31 === 1
    const sapType = (word2 >>> 28) & 0x7
    const sapDeltaTime = word2 & 0x0fffffff
    if (referencedSize <= 0) throw new Error('sidx 分片大小为 0')
    if (durationTicks <= 0) throw new Error('sidx 分片时长为 0')
    const startTime = (earliestPresentationTime + cumulativeTicks) / timescale
    cumulativeTicks += durationTicks
    const endTime = (earliestPresentationTime + cumulativeTicks) / timescale
    const startByte = anchorByte + cumulativeBytes
    cumulativeBytes += referencedSize
    const endByte = startByte + referencedSize - 1
    if (!Number.isSafeInteger(startByte) || !Number.isSafeInteger(endByte)) {
      throw new Error('sidx 分片字节区间超出安全整数范围')
    }
    references.push({
      index: i,
      referenceType,
      referencedSize,
      subsegmentDuration: durationTicks,
      startsWithSap,
      sapType,
      sapDeltaTime,
      startTime,
      endTime,
      startByte,
      endByte,
    })
  }

  return {
    version,
    referenceId,
    timescale,
    earliestPresentationTime,
    firstOffset,
    referenceCount,
    anchorByte,
    references,
  }
}

function validateSliceRange(startSec: number, endSec: number): void {
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
    throw new Error('切片起止时间无效')
  }
  if (startSec < 0) throw new Error('切片起点不能小于 0')
  if (endSec <= startSec) throw new Error('切片终点必须大于起点')
}

export function alignVideoSlice(
  sidx: SidxInfo,
  startSec: number,
  endSec: number,
  options: SliceAlignOptions = {},
): SliceAlignment {
  validateSliceRange(startSec, endSec)
  const { references } = sidx
  if (references.length === 0) throw new Error('视频 sidx 分片索引为空')
  const tolerance = Math.max(0, options.sapToleranceSec ?? 0)

  const lastReference = references[references.length - 1]!
  if (startSec >= lastReference.endTime - 1e-9) {
    throw new Error('切片起点超出视频 sidx 索引覆盖范围')
  }
  const sapRefs = references.filter((reference) => reference.startsWithSap)
  if (sapRefs.length === 0) throw new Error('视频 sidx 中没有可作为起点的关键帧分片')

  let first = sapRefs[0]!
  for (const reference of sapRefs) {
    if (reference.startTime <= startSec + tolerance + 1e-9) {
      first = reference
    } else {
      break
    }
  }
  if (first.startTime >= endSec - 1e-9) {
    throw new Error('所选区间未覆盖有效视频关键帧，请调整起止时间')
  }

  let last = first
  for (let index = first.index + 1; index < references.length; index += 1) {
    const reference = references[index]!
    if (reference.startTime < endSec - 1e-9) last = reference
    else break
  }
  const coveredEndTime = last.endTime
  const windowEnd = Math.min(endSec, coveredEndTime)
  if (windowEnd <= first.startTime + 1e-6) {
    throw new Error('所选视频区间过短')
  }

  return {
    firstRefIndex: first.index,
    lastRefIndex: last.index,
    requestedStart: startSec,
    requestedEnd: endSec,
    startTime: first.startTime,
    endTime: windowEnd,
    coveredEndTime,
    startByte: first.startByte,
    endByte: last.endByte,
    totalBytes: last.endByte - first.startByte + 1,
  }
}

export function alignAudioSlice(
  sidx: SidxInfo,
  windowStartSec: number,
  windowEndSec: number,
): SliceAlignment {
  validateSliceRange(windowStartSec, windowEndSec)
  const { references } = sidx
  if (references.length === 0) throw new Error('音频 sidx 分片索引为空')
  const overlapping = references.filter(
    (reference) =>
      reference.endTime > windowStartSec + 1e-6 && reference.startTime < windowEndSec - 1e-6,
  )
  const first = overlapping[0]
  const last = overlapping[overlapping.length - 1]
  if (!first || !last) {
    throw new Error('音频 sidx 索引未覆盖所选视频区间')
  }
  return {
    firstRefIndex: first.index,
    lastRefIndex: last.index,
    requestedStart: windowStartSec,
    requestedEnd: windowEndSec,
    startTime: first.startTime,
    endTime: windowEndSec,
    coveredEndTime: last.endTime,
    startByte: first.startByte,
    endByte: last.endByte,
    totalBytes: last.endByte - first.startByte + 1,
  }
}

export function planSlice(
  videoSidx: SidxInfo,
  audioSidx: SidxInfo | null,
  startSec: number,
  endSec: number,
  options: SliceAlignOptions = {},
): SlicePlan {
  const video = alignVideoSlice(videoSidx, startSec, endSec, options)
  const windowStart = video.startTime
  const windowEnd = video.endTime
  const audio = audioSidx ? alignAudioSlice(audioSidx, windowStart, windowEnd) : null
  return {
    video,
    audio,
    windowStart,
    windowEnd,
    duration: windowEnd - windowStart,
  }
}
