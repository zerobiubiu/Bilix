import MP4Box, {
  type MP4File,
  type MP4Info,
  type MP4Sample,
  type MP4TrackInfo,
} from 'mp4box'

const UINT32_MAX = 0xffffffff
const MOVIE_TIMESCALE = 1000
const IDENTITY_MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000]

interface TrackModel {
  kind: 'video' | 'audio'
  trackId: number
  timescale: number
  width: number
  height: number
  durationTicks: number
  samples: NormalizedSample[]
  chunks: TrackChunk[]
  stsdBox: Uint8Array
}

interface NormalizedSample {
  data: Uint8Array
  duration: number
  ctsOffset: number
  isSync: boolean
}

interface TrackChunk {
  trackIndex: number
  trackChunkIndex: number
  time: number
  samples: NormalizedSample[]
  byteLength: number
  relativeOffset: number
}

interface ExtractedTrack {
  kind: 'video' | 'audio'
  samples: MP4Sample[]
  timescale: number
  width: number
  height: number
  channelCount: number
  sampleRate: number
  sampleSize: number
  sampleEntryType: string
  descriptionBoxes: unknown[]
}

export interface RawBox {
  type: string
  raw: Uint8Array
  payload: Uint8Array
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0
  for (const part of parts) total += part.byteLength
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.byteLength
  }
  return out
}

function u16(value: number): Uint8Array {
  const out = new Uint8Array(2)
  new DataView(out.buffer).setUint16(0, value & 0xffff)
  return out
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value >>> 0)
  return out
}

function i32(value: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setInt32(0, value | 0)
  return out
}

function u64(value: number): Uint8Array {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setBigUint64(0, BigInt(Math.max(0, Math.round(value))))
  return out
}

function asciiBytes(type: string): Uint8Array {
  const out = new Uint8Array(4)
  for (let i = 0; i < 4; i += 1) out[i] = type.charCodeAt(i) & 0xff
  return out
}

function makeBox(type: string, ...parts: Uint8Array[]): Uint8Array {
  const payload = parts.length === 1 ? parts[0]! : concatBytes(parts)
  const size = payload.byteLength + 8
  if (size > UINT32_MAX) throw new Error(`MP4 box ${type} 体积超出 32 位限制`)
  return concatBytes([u32(size), asciiBytes(type), payload])
}

function makeFullBoxParts(type: string, version: number, flags: number, parts: readonly Uint8Array[]): Uint8Array {
  const header = new Uint8Array(4)
  header[0] = version & 0xff
  header[1] = (flags >> 16) & 0xff
  header[2] = (flags >> 8) & 0xff
  header[3] = flags & 0xff
  return makeBox(type, header, concatBytes(parts))
}

export function parseBoxList(data: Uint8Array, label = 'MP4'): RawBox[] {
  const boxes: RawBox[] = []
  let offset = 0
  while (offset < data.byteLength) {
    if (offset + 8 > data.byteLength) throw new Error(`${label} 元数据头不完整`)
    const view = new DataView(data.buffer, data.byteOffset + offset, 8)
    let size = view.getUint32(0)
    const type = String.fromCharCode(
      data[offset + 4]!,
      data[offset + 5]!,
      data[offset + 6]!,
      data[offset + 7]!,
    )
    let headerSize = 8
    if (size === 1) {
      if (offset + 16 > data.byteLength) throw new Error(`${label} 扩展 box 头不完整`)
      const wideSize = new DataView(data.buffer, data.byteOffset + offset + 8, 8).getBigUint64(0)
      const numeric = Number(wideSize)
      if (!Number.isSafeInteger(numeric) || numeric < 16) throw new Error(`${label} 扩展 box 大小无效`)
      size = numeric
      headerSize = 16
    } else if (size === 0) {
      size = data.byteLength - offset
    }
    if (size < headerSize || offset + size > data.byteLength) {
      throw new Error(`${label} box ${type} 长度无效`)
    }
    const raw = data.subarray(offset, offset + size)
    boxes.push({
      type,
      raw,
      payload: data.subarray(offset + headerSize, offset + size),
    })
    offset += size
  }
  return boxes
}

function readU32(data: Uint8Array, offset: number): number {
  return new DataView(data.buffer, data.byteOffset + offset, 4).getUint32(0)
}

function ensureMp4BoxParserGuard(): void {
  const parser = (MP4Box as unknown as { BoxParser?: Record<string, unknown> }).BoxParser
  if (!parser || typeof parser.parseOneBox !== 'function') return
  if (parser.__bilixGuarded === true) return
  const OK = parser.OK
  const ERR = parser.ERR_NOT_ENOUGH_DATA
  if (typeof OK !== 'number' || typeof ERR !== 'number') return
  const original = parser.parseOneBox as (
    this: unknown,
    stream: unknown,
    headerOnly?: boolean,
    parentSize?: number,
  ) => { code?: number; box?: { size?: number; type?: string } } | undefined
  parser.parseOneBox = function guardedParseOneBox(
    this: unknown,
    stream: unknown,
    headerOnly?: boolean,
    parentSize?: number,
  ) {
    const result = original.call(this, stream, headerOnly, parentSize)
    if (
      result &&
      result.code === OK &&
      result.box &&
      result.box.size === 0 &&
      result.box.type !== 'mdat'
    ) {
      return { code: ERR }
    }
    return result
  }
  parser.__bilixGuarded = true
}

interface TrackObjectShape {
  mdia?: {
    minf?: {
      stbl?: {
        stsd?: {
          entries?: Array<{
            type?: string
            boxes?: unknown[]
            width?: number
            height?: number
            samplerate?: number
            channel_count?: number
            samplesize?: number
          }>
        }
      }
    }
  }
  samples?: unknown[]
}

function extractTrack(
  buffer: ArrayBuffer,
  kind: 'video' | 'audio',
  onProgress?: (ratio: number) => void,
): ExtractedTrack {
  const label = kind === 'video' ? '视频轨' : '音频轨'
  const input: MP4File = MP4Box.createFile()
  const samples: MP4Sample[] = []
  let parseError: string | null = null
  let sourceTrack: MP4TrackInfo | null = null
  let sourceTrackId = -1
  let sourceTimescale = 0
  let entryBox: {
    type?: string
    boxes?: unknown[]
    width?: number
    height?: number
    samplerate?: number
    channel_count?: number
    samplesize?: number
  } | null = null

  input.onError = (error: string) => {
    parseError = String(error || '未知解析错误')
  }
  input.onReady = (info: MP4Info) => {
    const list = kind === 'video' ? info.videoTracks : info.audioTracks
    const track = list[0]
    if (!track) return
    sourceTrack = track
    sourceTrackId = track.id
    sourceTimescale = track.timescale
    const trackObject = input.getTrackById(track.id) as TrackObjectShape | null
    const entries = trackObject?.mdia?.minf?.stbl?.stsd?.entries
    entryBox = entries?.[0] ?? null
    input.setExtractionOptions(track.id, null, { nbSamples: 2000 })
    input.start()
  }
  input.onSamples = (_id: number, _user: unknown, batch: MP4Sample[]) => {
    for (const sample of batch) samples.push(sample)
    onProgress?.(Math.min(1, samples.length > 0 ? 0.2 : 0.05))
  }

  const appendBuffer = buffer as ArrayBuffer & { fileStart: number }
  appendBuffer.fileStart = 0
  input.appendBuffer(appendBuffer)
  input.flush()
  if (parseError) throw new Error(`${label}解析失败：${parseError}`)
  const finalTrack = sourceTrack as MP4TrackInfo | null
  if (!finalTrack || sourceTrackId < 0 || !Number.isFinite(sourceTimescale) || sourceTimescale <= 0) {
    throw new Error(`${label}未找到有效轨道`)
  }
  if (samples.length === 0) throw new Error(`${label}未能提取有效样本`)

  const trackObject = input.getTrackById(sourceTrackId) as TrackObjectShape | null
  const expected = trackObject?.samples?.length
  if (typeof expected === 'number' && expected !== samples.length) {
    throw new Error(`${label}样本不完整（预期 ${expected}，实际 ${samples.length}）`)
  }

  const finalEntry = entryBox as {
    type?: string
    boxes?: unknown[]
    width?: number
    height?: number
    samplerate?: number
    channel_count?: number
    samplesize?: number
  } | null
  const codec = finalTrack.codec || ''
  const sampleEntryType = finalEntry?.type || codec.slice(0, 4) || (kind === 'video' ? 'avc1' : 'mp4a')
  const descriptionBoxes = Array.isArray(finalEntry?.boxes) ? finalEntry.boxes : []
  const width =
    finalTrack.track_width ??
    finalTrack.video?.width ??
    finalEntry?.width ??
    0
  const height =
    finalTrack.track_height ??
    finalTrack.video?.height ??
    finalEntry?.height ??
    0
  const channelCount = finalTrack.audio?.channel_count ?? finalTrack.channel_count ?? 2
  const sampleRate =
    finalTrack.audio?.sample_rate ?? finalTrack.samplerate ?? finalEntry?.samplerate ?? 48000
  const sampleSize = finalTrack.audio?.sample_size ?? finalTrack.samplesize ?? finalEntry?.samplesize ?? 16

  return {
    kind,
    samples,
    timescale: sourceTimescale,
    width: Number.isFinite(width) && width > 0 ? Math.round(width) : 0,
    height: Number.isFinite(height) && height > 0 ? Math.round(height) : 0,
    channelCount: Number.isFinite(channelCount) && channelCount > 0 ? Math.round(channelCount) : 2,
    sampleRate: Number.isFinite(sampleRate) && sampleRate > 0 ? Math.round(sampleRate) : 48000,
    sampleSize: Number.isFinite(sampleSize) && sampleSize > 0 ? Math.round(sampleSize) : 16,
    sampleEntryType,
    descriptionBoxes,
  }
}

function buildSkeleton(extracted: ExtractedTrack[]): { ftyp: Uint8Array; moov: Uint8Array; traks: RawBox[] } {
  const output = MP4Box.createFile()
  for (const track of extracted) {
    const id = output.addTrack({
      type: track.sampleEntryType,
      hdlr: track.kind === 'video' ? 'vide' : 'soun',
      timescale: track.timescale,
      width: track.kind === 'video' ? track.width || 320 : 0,
      height: track.kind === 'video' ? track.height || 240 : 0,
      language: 'und',
      name: track.kind === 'video' ? 'VideoHandler' : 'SoundHandler',
      description_boxes: track.descriptionBoxes,
      channel_count: track.channelCount,
      samplerate: track.sampleRate,
      samplesize: track.sampleSize,
    })
    if (id == null) {
      throw new Error(`不支持的${track.kind === 'video' ? '视频' : '音频'}编码：${track.sampleEntryType}`)
    }
  }
  const metadata = new Uint8Array(output.getBuffer())
  const top = parseBoxList(metadata, '包装骨架')
  const ftypRaw = top.find((box) => box.type === 'ftyp')?.raw
  const moovBox = top.find((box) => box.type === 'moov')
  if (!ftypRaw || !moovBox) throw new Error('MP4 包装骨架缺少 ftyp/moov')
  const moovChildren = parseBoxList(moovBox.payload, 'moov')
  const traks = moovChildren.filter((box) => box.type === 'trak')
  if (traks.length !== extracted.length) {
    throw new Error('MP4 包装骨架轨道数量不匹配')
  }
  return {
    ftyp: Uint8Array.from(ftypRaw),
    moov: Uint8Array.from(moovBox.raw),
    traks,
  }
}

function buildTrackModel(
  extracted: ExtractedTrack,
  trackId: number,
  skeletonTrak: RawBox,
  onProgress?: (ratio: number) => void,
): TrackModel {
  const trakChildren = parseBoxList(skeletonTrak.payload, 'trak')
  const mdiaBox = trakChildren.find((box) => box.type === 'mdia')
  if (!mdiaBox) throw new Error('MP4 骨架缺少 mdia')
  const mdiaChildren = parseBoxList(mdiaBox.payload, 'mdia')
  const minfBox = mdiaChildren.find((box) => box.type === 'minf')
  if (!minfBox) throw new Error('MP4 骨架缺少 minf')
  const minfChildren = parseBoxList(minfBox.payload, 'minf')
  const stblBox = minfChildren.find((box) => box.type === 'stbl')
  if (!stblBox) throw new Error('MP4 骨架缺少 stbl')
  const stblChildren = parseBoxList(stblBox.payload, 'stbl')
  const stsdBox = stblChildren.find((box) => box.type === 'stsd')
  if (!stsdBox) throw new Error('MP4 骨架缺少 stsd')

  const timescale = extracted.timescale
  const origin = extracted.samples[0]!.dts
  const samples: NormalizedSample[] = []
  const chunks: TrackChunk[] = []
  let currentChunk: TrackChunk | null = null
  let durationTicks = 0

  for (let index = 0; index < extracted.samples.length; index += 1) {
    const sample = extracted.samples[index]!
    const data = sample.data instanceof Uint8Array ? sample.data : new Uint8Array(sample.data)
    const duration = Number(sample.duration)
    const cts = Number(sample.cts)
    const dts = Number(sample.dts)
    if (
      !Number.isInteger(duration) ||
      duration <= 0 ||
      duration > UINT32_MAX ||
      !Number.isFinite(cts) ||
      !Number.isFinite(dts) ||
      data.byteLength === 0 ||
      data.byteLength > UINT32_MAX
    ) {
      throw new Error('MP4 样本数据或时间信息无效')
    }
    const ctsOffset = Math.round(cts - dts)
    if (!Number.isInteger(ctsOffset) || ctsOffset < -0x80000000 || ctsOffset > 0x7fffffff) {
      throw new Error('MP4 显示时间偏移超出范围')
    }
    const normalized: NormalizedSample = {
      data,
      duration,
      ctsOffset,
      isSync: Boolean(sample.is_sync),
    }
    const relativeTime = (dts - origin) / timescale
    if (!Number.isFinite(relativeTime)) throw new Error('MP4 样本时间轴无效')
    if (!currentChunk || relativeTime - currentChunk.time >= 1) {
      currentChunk = {
        trackIndex: trackId - 1,
        trackChunkIndex: chunks.length,
        time: Math.max(0, relativeTime),
        samples: [],
        byteLength: 0,
        relativeOffset: 0,
      }
      chunks.push(currentChunk)
    }
    currentChunk.samples.push(normalized)
    currentChunk.byteLength += data.byteLength
    samples.push(normalized)
    durationTicks += duration
    if (index % 500 === 0) {
      onProgress?.(index / extracted.samples.length)
    }
  }

  if (!Number.isSafeInteger(durationTicks) || durationTicks <= 0) {
    throw new Error('MP4 轨道时长无效')
  }

  return {
    kind: extracted.kind,
    trackId,
    timescale,
    width: extracted.width,
    height: extracted.height,
    durationTicks,
    samples,
    chunks,
    stsdBox: Uint8Array.from(stsdBox.raw),
  }
}

function runLength(values: readonly number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = []
  for (const value of values) {
    const last = runs[runs.length - 1]
    if (last && last[1] === value) {
      last[0] += 1
    } else {
      runs.push([1, value])
    }
  }
  return runs
}

function buildTkhd(track: TrackModel, movieDuration: number): Uint8Array {
  const version = movieDuration > UINT32_MAX ? 1 : 0
  const flags = 7
  const volume = track.kind === 'video' ? 0 : 0x0100
  const widthFixed = track.kind === 'video' ? Math.round(track.width) * 65536 : 0
  const heightFixed = track.kind === 'video' ? Math.round(track.height) * 65536 : 0
  const parts: Uint8Array[] = []
  if (version === 0) {
    parts.push(u32(0), u32(0), u32(track.trackId), u32(0), u32(movieDuration))
  } else {
    parts.push(u64(0), u64(0), u32(track.trackId), u32(0), u64(movieDuration))
  }
  parts.push(u32(0), u32(0))
  parts.push(u16(0), u16(0), u16(volume), u16(0))
  parts.push(...IDENTITY_MATRIX.map((value) => u32(value)))
  parts.push(u32(widthFixed), u32(heightFixed))
  return makeFullBoxParts('tkhd', version, flags, parts)
}

function buildMdhd(track: TrackModel): Uint8Array {
  const version = track.durationTicks > UINT32_MAX ? 1 : 0
  const parts: Uint8Array[] = []
  if (version === 0) {
    parts.push(u32(0), u32(0), u32(track.timescale), u32(track.durationTicks))
  } else {
    parts.push(u64(0), u64(0), u32(track.timescale), u64(track.durationTicks))
  }
  parts.push(u16(0x55c4), u16(0))
  return makeFullBoxParts('mdhd', version, 0, parts)
}

function buildMvhd(tracks: TrackModel[], totalMovieDuration: number): Uint8Array {
  const version = totalMovieDuration > UINT32_MAX ? 1 : 0
  const parts: Uint8Array[] = []
  if (version === 0) {
    parts.push(u32(0), u32(0), u32(MOVIE_TIMESCALE), u32(totalMovieDuration))
  } else {
    parts.push(u64(0), u64(0), u32(MOVIE_TIMESCALE), u64(totalMovieDuration))
  }
  parts.push(u32(0x00010000))
  parts.push(u16(0x0100), u16(0))
  parts.push(u32(0), u32(0))
  parts.push(...IDENTITY_MATRIX.map((value) => u32(value)))
  for (let i = 0; i < 6; i += 1) parts.push(u32(0))
  parts.push(u32(tracks.length + 1))
  return makeFullBoxParts('mvhd', version, 0, parts)
}

function buildStbl(track: TrackModel, chunkOffsets: readonly number[], wideOffsets: boolean): Uint8Array {
  const durations = track.samples.map((sample) => sample.duration)
  const durationRuns = runLength(durations)
  const sttsParts: Uint8Array[] = [u32(durationRuns.length)]
  for (const [count, value] of durationRuns) sttsParts.push(u32(count), u32(value))
  const stts = makeFullBoxParts('stts', 0, 0, sttsParts)

  const offsets = track.samples.map((sample) => sample.ctsOffset)
  const hasCompositionOffsets = offsets.some((value) => value !== 0)
  let ctts: Uint8Array | null = null
  if (hasCompositionOffsets) {
    const signed = offsets.some((value) => value < 0)
    const offsetRuns = runLength(offsets)
    const cttsParts: Uint8Array[] = [u32(offsetRuns.length)]
    for (const [count, value] of offsetRuns) {
      cttsParts.push(u32(count), signed ? i32(value) : u32(value))
    }
    ctts = makeFullBoxParts('ctts', signed ? 1 : 0, 0, cttsParts)
  }

  const stscEntries: Array<[number, number, number]> = []
  track.chunks.forEach((chunk, index) => {
    const samplesPerChunk = chunk.samples.length
    const previous = stscEntries[stscEntries.length - 1]
    if (!previous || previous[1] !== samplesPerChunk) {
      stscEntries.push([index + 1, samplesPerChunk, 1])
    }
  })
  const stscParts: Uint8Array[] = [u32(stscEntries.length)]
  for (const [firstChunk, samplesPerChunk, descIndex] of stscEntries) {
    stscParts.push(u32(firstChunk), u32(samplesPerChunk), u32(descIndex))
  }
  const stsc = makeFullBoxParts('stsc', 0, 0, stscParts)

  const stszParts: Uint8Array[] = [u32(0), u32(track.samples.length)]
  for (const sample of track.samples) stszParts.push(u32(sample.data.byteLength))
  const stsz = makeFullBoxParts('stsz', 0, 0, stszParts)

  const offsetParts: Uint8Array[] = [u32(chunkOffsets.length)]
  for (const offset of chunkOffsets) {
    offsetParts.push(wideOffsets ? u64(offset) : u32(offset))
  }
  const chunkOffsetBox = makeFullBoxParts(wideOffsets ? 'co64' : 'stco', 0, 0, offsetParts)

  const syncNumbers: number[] = []
  track.samples.forEach((sample, index) => {
    if (sample.isSync) syncNumbers.push(index + 1)
  })
  let stss: Uint8Array | null = null
  if (syncNumbers.length > 0 && syncNumbers.length !== track.samples.length) {
    const stssParts: Uint8Array[] = [u32(syncNumbers.length)]
    for (const sync of syncNumbers) stssParts.push(u32(sync))
    stss = makeFullBoxParts('stss', 0, 0, stssParts)
  }

  const parts: Uint8Array[] = [track.stsdBox, stts]
  if (ctts) parts.push(ctts)
  parts.push(stsc, stsz, chunkOffsetBox)
  if (stss) parts.push(stss)
  return makeBox('stbl', ...parts)
}

function rebuildTrak(
  track: TrackModel,
  skeletonTrak: RawBox,
  movieDuration: number,
  chunkOffsets: readonly number[],
  wideOffsets: boolean,
): Uint8Array {
  const trakChildren = parseBoxList(skeletonTrak.payload, 'trak')
  const outChildren: Uint8Array[] = []
  let hadTkhd = false
  let hadMdia = false
  for (const child of trakChildren) {
    if (child.type === 'tkhd') {
      hadTkhd = true
      outChildren.push(buildTkhd(track, movieDuration))
    } else if (child.type === 'mdia') {
      hadMdia = true
      const mdiaChildren = parseBoxList(child.payload, 'mdia')
      const mdiaParts: Uint8Array[] = []
      for (const mdiaChild of mdiaChildren) {
        if (mdiaChild.type === 'mdhd') {
          mdiaParts.push(buildMdhd(track))
        } else if (mdiaChild.type === 'minf') {
          const minfChildren = parseBoxList(mdiaChild.payload, 'minf')
          const minfParts: Uint8Array[] = []
          for (const minfChild of minfChildren) {
            if (minfChild.type === 'stbl') {
              minfParts.push(buildStbl(track, chunkOffsets, wideOffsets))
            } else {
              minfParts.push(Uint8Array.from(minfChild.raw))
            }
          }
          mdiaParts.push(makeBox('minf', ...minfParts))
        } else {
          mdiaParts.push(Uint8Array.from(mdiaChild.raw))
        }
      }
      outChildren.push(makeBox('mdia', ...mdiaParts))
    } else if (child.type === 'edts') {
      // 丢弃骨架中的编辑列表，确保时间轴从 0 开始。
      continue
    } else {
      outChildren.push(Uint8Array.from(child.raw))
    }
  }
  if (!hadTkhd) outChildren.unshift(buildTkhd(track, movieDuration))
  if (!hadMdia) throw new Error('MP4 骨架缺少 mdia')
  return makeBox('trak', ...outChildren)
}

function buildMoov(
  tracks: TrackModel[],
  skeletonTraks: RawBox[],
  chunkOffsets: number[][],
  wideOffsets: boolean,
): { moov: Uint8Array; movieDurations: number[]; totalMovieDuration: number } {
  const movieDurations = tracks.map((track) =>
    Math.ceil((track.durationTicks / track.timescale) * MOVIE_TIMESCALE),
  )
  const totalMovieDuration = Math.max(1, ...movieDurations)
  const parts: Uint8Array[] = [buildMvhd(tracks, totalMovieDuration)]
  tracks.forEach((track, index) => {
    const skeletonTrak = skeletonTraks[index]!
    parts.push(
      rebuildTrak(track, skeletonTrak, movieDurations[index]!, chunkOffsets[index]!, wideOffsets),
    )
  })
  return { moov: makeBox('moov', ...parts), movieDurations, totalMovieDuration }
}

function validateInputBuffer(buffer: ArrayBuffer, label: string): void {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0) {
    throw new Error(`${label}为空`)
  }
}

export interface MuxProgress {
  stage: 'extract' | 'build' | 'write'
  ratio: number
}

export interface SliceMuxWindow {
  startSec: number
  endSec: number
}

export interface MuxOptions {
  /** 区间切片：按源绝对秒数裁剪并重基时间轴，保证视频首帧从 0 开始且音画共用同一时间原点。 */
  slice?: SliceMuxWindow
}

function trimExtractedTracksForSlice(
  tracks: ExtractedTrack[],
  slice: SliceMuxWindow,
): ExtractedTrack[] {
  if (!Number.isFinite(slice.startSec) || !Number.isFinite(slice.endSec) || slice.endSec <= slice.startSec) {
    throw new Error('切片裁剪时间窗口无效')
  }
  const videoTrack = tracks.find((track) => track.kind === 'video')
  let originSec = slice.startSec
  if (videoTrack) {
    let minimumCts = Infinity
    for (const sample of videoTrack.samples) {
      const ctsSec = Number(sample.cts) / videoTrack.timescale
      if (Number.isFinite(ctsSec) && ctsSec < minimumCts) minimumCts = ctsSec
    }
    if (Number.isFinite(minimumCts)) originSec = minimumCts
  }
  const endSec = slice.endSec
  const epsilon = 1e-3
  const out: ExtractedTrack[] = []
  for (const track of tracks) {
    const filtered = track.samples.filter((sample) => {
      const ctsSec = Number(sample.cts) / track.timescale
      if (!Number.isFinite(ctsSec)) return false
      if (track.kind === 'video') return ctsSec < endSec - epsilon
      return ctsSec >= originSec - epsilon && ctsSec < endSec - epsilon
    })
    if (filtered.length === 0) {
      if (track.kind === 'video') throw new Error('视频轨在切片区间内没有样本')
      continue
    }
    let decodeTicks = 0
    const transformed: MP4Sample[] = filtered.map((sample) => {
      const duration = Math.max(1, Math.round(Number(sample.duration)))
      const presentationTicks = Math.max(
        0,
        Math.round((Number(sample.cts) / track.timescale - originSec) * track.timescale),
      )
      const next: MP4Sample = {
        ...sample,
        dts: decodeTicks,
        cts: presentationTicks,
        duration,
        is_sync: Boolean(sample.is_sync),
      }
      decodeTicks += duration
      return next
    })
    out.push({ ...track, samples: transformed })
  }
  if (!out.some((track) => track.kind === 'video')) throw new Error('切片输出缺少视频轨')
  return out
}

export async function muxTracksToMp4(
  videoBuffer: ArrayBuffer,
  audioBuffer: ArrayBuffer | null,
  onProgress?: (progress: MuxProgress) => void,
  options?: MuxOptions,
): Promise<Uint8Array> {
  ensureMp4BoxParserGuard()
  validateInputBuffer(videoBuffer, '视频轨')
  if (audioBuffer) validateInputBuffer(audioBuffer, '音频轨')

  const report = (stage: MuxProgress['stage'], ratio: number) => {
    onProgress?.({ stage, ratio: Math.max(0, Math.min(1, ratio)) })
  }

  report('extract', 0.02)
  const extractedVideo = extractTrack(videoBuffer, 'video', (ratio) => report('extract', 0.02 + ratio * 0.23))
  const extractedTracks: ExtractedTrack[] = [extractedVideo]
  report('extract', 0.27)
  if (audioBuffer) {
    const extractedAudio = extractTrack(audioBuffer, 'audio', (ratio) => report('extract', 0.27 + ratio * 0.23))
    extractedTracks.push(extractedAudio)
  }
  report('build', 0.52)

  const finalTracks = options?.slice
    ? trimExtractedTracksForSlice(extractedTracks, options.slice)
    : extractedTracks
  const skeleton = buildSkeleton(finalTracks)
  const tracks: TrackModel[] = finalTracks.map((extracted, index) => {
    const model = buildTrackModel(extracted, index + 1, skeleton.traks[index]!, (ratio) => {
      report('build', 0.52 + ratio * 0.16)
    })
    return model
  })
  report('build', 0.7)

  const allChunks: TrackChunk[] = []
  for (const track of tracks) {
    for (const chunk of track.chunks) allChunks.push(chunk)
  }
  allChunks.sort(
    (a, b) =>
      a.time - b.time ||
      a.trackIndex - b.trackIndex ||
      a.trackChunkIndex - b.trackChunkIndex,
  )
  let payloadBytes = 0
  for (const chunk of allChunks) {
    chunk.relativeOffset = payloadBytes
    payloadBytes += chunk.byteLength
  }
  if (!Number.isSafeInteger(payloadBytes) || payloadBytes <= 0) {
    throw new Error('MP4 媒体数据为空')
  }

  const mdatHeader = (() => {
    const size = payloadBytes + 8
    if (size <= UINT32_MAX) {
      return concatBytes([u32(size), asciiBytes('mdat')])
    }
    return concatBytes([u32(1), asciiBytes('mdat'), u64(payloadBytes + 16)])
  })()

  const trackChunkCounts = tracks.map((track) => track.chunks.length)
  let wideOffsets = false
  let placeholderOffsets = tracks.map((_, index) => new Array<number>(trackChunkCounts[index]!).fill(0))
  let moovBuild = buildMoov(tracks, skeleton.traks, placeholderOffsets, wideOffsets)
  let baseOffset = skeleton.ftyp.byteLength + moovBuild.moov.byteLength + mdatHeader.byteLength
  if (baseOffset + payloadBytes > UINT32_MAX) {
    wideOffsets = true
    placeholderOffsets = tracks.map((_, index) => new Array<number>(trackChunkCounts[index]!).fill(0))
    moovBuild = buildMoov(tracks, skeleton.traks, placeholderOffsets, wideOffsets)
    baseOffset = skeleton.ftyp.byteLength + moovBuild.moov.byteLength + mdatHeader.byteLength
  }

  const trackChunkOffsets: number[][] = tracks.map((_, index) =>
    new Array<number>(trackChunkCounts[index]!).fill(0),
  )
  for (const chunk of allChunks) {
    trackChunkOffsets[chunk.trackIndex]![chunk.trackChunkIndex] = baseOffset + chunk.relativeOffset
  }
  moovBuild = buildMoov(tracks, skeleton.traks, trackChunkOffsets, wideOffsets)
  baseOffset = skeleton.ftyp.byteLength + moovBuild.moov.byteLength + mdatHeader.byteLength
  // 元数据长度在第二次构建后应保持一致（offsets 数值宽度未变）。
  for (const chunk of allChunks) {
    trackChunkOffsets[chunk.trackIndex]![chunk.trackChunkIndex] = baseOffset + chunk.relativeOffset
  }

  const totalSize = skeleton.ftyp.byteLength + moovBuild.moov.byteLength + mdatHeader.byteLength + payloadBytes
  if (!Number.isSafeInteger(totalSize) || totalSize > 0x7fffffff) {
    throw new Error('输出 MP4 超出当前阶段内存上限')
  }
  const output = new Uint8Array(totalSize)
  let cursor = 0
  output.set(skeleton.ftyp, cursor)
  cursor += skeleton.ftyp.byteLength
  output.set(moovBuild.moov, cursor)
  cursor += moovBuild.moov.byteLength
  output.set(mdatHeader, cursor)
  cursor += mdatHeader.byteLength
  report('write', 0.75)
  let written = 0
  for (const chunk of allChunks) {
    for (const sample of chunk.samples) {
      output.set(sample.data, cursor)
      cursor += sample.data.byteLength
      written += sample.data.byteLength
    }
    if (written > 0) {
      report('write', 0.75 + (written / payloadBytes) * 0.25)
    }
  }
  if (cursor !== totalSize) throw new Error('MP4 写入长度不一致')
  report('write', 1)
  return output
}

export function listTopLevelBoxTypes(bytes: Uint8Array): string[] {
  return parseBoxList(bytes, '输出 MP4').map((box) => box.type)
}

export function getTopLevelMoovTimescale(bytes: Uint8Array): number {
  const top = parseBoxList(bytes, '输出 MP4')
  const moov = top.find((box) => box.type === 'moov')
  if (!moov) return 0
  const children = parseBoxList(moov.payload, 'moov')
  const mvhd = children.find((box) => box.type === 'mvhd')
  if (!mvhd) return 0
  const version = mvhd.payload[0] ?? 0
  const offset = version === 1 ? 20 : 12
  return readU32(mvhd.payload, offset)
}
