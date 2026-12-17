import { isAbortError } from '../api/errors'
import {
  errorMessageOf,
  fetchRangeBytes,
  fetchSourceSizeWithFailover,
  MEDIA_CHUNK_SIZE,
  MediaDownloadError,
} from './download'
import { parseBoxList, type RawBox } from './mp4Mux'

export interface SeekableSink {
  write(chunk: Uint8Array): Promise<void>
  seek(position: number): Promise<void>
  close(): Promise<void>
  abort(): Promise<void>
}

export class FileSystemSeekableSink implements SeekableSink {
  private closed = false

  constructor(private readonly writable: FileSystemWritableFileStream) {}

  async write(chunk: Uint8Array): Promise<void> {
    await this.writable.write(chunk as unknown as FileSystemWriteChunkType)
  }

  async seek(position: number): Promise<void> {
    await this.writable.seek(position)
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    await this.writable.close()
  }

  async abort(): Promise<void> {
    if (this.closed) return
    this.closed = true
    try {
      await this.writable.abort()
    } catch {
      // 流已关闭或不可中止时忽略。
    }
  }
}

const UINT32_MAX = 0xffffffff
const MOVIE_TIMESCALE = 1000
const IDENTITY_MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000]
const OUTPUT_BUFFER_FLUSH_BYTES = 512 * 1024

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

function u64(value: number): Uint8Array {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setBigUint64(0, BigInt(Math.max(0, Math.round(value))))
  return out
}

function ascii4(type: string): Uint8Array {
  const out = new Uint8Array(4)
  for (let i = 0; i < 4; i += 1) out[i] = type.charCodeAt(i) & 0xff
  return out
}

function readFourCC(data: Uint8Array, offset: number): string {
  return String.fromCharCode(
    data[offset] ?? 0,
    data[offset + 1] ?? 0,
    data[offset + 2] ?? 0,
    data[offset + 3] ?? 0,
  )
}

function readU32(data: Uint8Array, offset: number): number {
  return new DataView(data.buffer, data.byteOffset + offset, 4).getUint32(0)
}

function readI32(data: Uint8Array, offset: number): number {
  return new DataView(data.buffer, data.byteOffset + offset, 4).getInt32(0)
}

function readU64Safe(data: Uint8Array, offset: number): number {
  const value = new DataView(data.buffer, data.byteOffset + offset, 8).getBigUint64(0)
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('MP4 64 位数值超出安全整数范围')
  }
  return Number(value)
}

function readU24(data: Uint8Array, offset: number): number {
  return ((data[offset] ?? 0) << 16) | ((data[offset + 1] ?? 0) << 8) | (data[offset + 2] ?? 0)
}

function makeBox(type: string, ...parts: Uint8Array[]): Uint8Array {
  const payload = parts.length === 1 ? parts[0]! : concatBytes(parts)
  const total = payload.byteLength + 8
  if (total > UINT32_MAX) throw new Error(`MP4 box ${type} 体积超出 32 位限制`)
  const out = new Uint8Array(total)
  new DataView(out.buffer).setUint32(0, total)
  out.set(ascii4(type), 4)
  out.set(payload, 8)
  return out
}

function makeFullBox(type: string, version: number, flags: number, body: Uint8Array): Uint8Array {
  const total = 12 + body.byteLength
  if (total > UINT32_MAX) throw new Error(`MP4 box ${type} 体积超出 32 位限制`)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint32(0, total)
  out.set(ascii4(type), 4)
  out[8] = version & 0xff
  out[9] = (flags >> 16) & 0xff
  out[10] = (flags >> 8) & 0xff
  out[11] = flags & 0xff
  out.set(body, 12)
  return out
}

export function encodeCo64Offsets(offsets: readonly number[]): Uint8Array {
  const out = new Uint8Array(offsets.length * 8)
  const view = new DataView(out.buffer)
  offsets.forEach((offset, index) => {
    if (!Number.isSafeInteger(offset) || offset < 0) {
      throw new Error('co64 偏移值无效')
    }
    view.setBigUint64(index * 8, BigInt(offset))
  })
  return out
}

export function decodeCo64Offsets(bytes: Uint8Array): number[] {
  if (bytes.byteLength % 8 !== 0) throw new Error('co64 数据长度不是 8 的倍数')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out: number[] = []
  for (let offset = 0; offset < bytes.byteLength; offset += 8) {
    const value = view.getBigUint64(offset)
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('co64 偏移值超出安全整数范围')
    out.push(Number(value))
  }
  return out
}

export interface InitTrexDefaults {
  trackId: number
  defaultSampleDescriptionIndex: number
  defaultSampleDuration: number
  defaultSampleSize: number
  defaultSampleFlags: number
}

export interface InitTrackInfo {
  trackId: number
  kind: 'video' | 'audio' | 'other'
  handler: string
  timescale: number
  width: number
  height: number
  sampleEntryRaw: Uint8Array
  trex: InitTrexDefaults | null
}

function parseTrex(box: RawBox): InitTrexDefaults | null {
  const payload = box.payload
  if (payload.byteLength < 24) return null
  return {
    trackId: readU32(payload, 4),
    defaultSampleDescriptionIndex: readU32(payload, 8),
    defaultSampleDuration: readU32(payload, 12),
    defaultSampleSize: readU32(payload, 16),
    defaultSampleFlags: readU32(payload, 20),
  }
}

function parseStsdEntryRaw(stsdPayload: Uint8Array): Uint8Array | null {
  if (stsdPayload.byteLength < 16) return null
  const entryCount = readU32(stsdPayload, 4)
  if (entryCount <= 0) return null
  const entryStart = 8
  const entrySize = readU32(stsdPayload, entryStart)
  if (entrySize < 8 || entryStart + entrySize > stsdPayload.byteLength) return null
  return stsdPayload.slice(entryStart, entryStart + entrySize)
}

function parseInitTrak(trakBox: RawBox, trexList: InitTrexDefaults[]): InitTrackInfo | null {
  const children = parseBoxList(trakBox.payload, 'trak')
  const tkhd = children.find((box) => box.type === 'tkhd')
  const mdia = children.find((box) => box.type === 'mdia')
  if (!tkhd || !mdia || tkhd.payload.byteLength < 24) return null
  const tkhdVersion = tkhd.payload[0] ?? 0
  const trackIdOffset = tkhdVersion === 1 ? 20 : 12
  const trackId = readU32(tkhd.payload, trackIdOffset)
  const widthFixed = readU32(tkhd.payload, tkhd.payload.byteLength - 8)
  const heightFixed = readU32(tkhd.payload, tkhd.payload.byteLength - 4)
  const width = Math.round(widthFixed / 65536)
  const height = Math.round(heightFixed / 65536)

  const mdiaChildren = parseBoxList(mdia.payload, 'mdia')
  const mdhd = mdiaChildren.find((box) => box.type === 'mdhd')
  const hdlr = mdiaChildren.find((box) => box.type === 'hdlr')
  const minf = mdiaChildren.find((box) => box.type === 'minf')
  if (!mdhd || !hdlr || !minf || mdhd.payload.byteLength < 24 || hdlr.payload.byteLength < 12) {
    return null
  }
  const mdhdVersion = mdhd.payload[0] ?? 0
  const timescale = readU32(mdhd.payload, mdhdVersion === 1 ? 20 : 12)
  if (!Number.isFinite(timescale) || timescale <= 0) return null
  const handler = readFourCC(hdlr.payload, 8)
  const minfChildren = parseBoxList(minf.payload, 'minf')
  const stbl = minfChildren.find((box) => box.type === 'stbl')
  if (!stbl) return null
  const stblChildren = parseBoxList(stbl.payload, 'stbl')
  const stsd = stblChildren.find((box) => box.type === 'stsd')
  if (!stsd) return null
  const sampleEntryRaw = parseStsdEntryRaw(stsd.payload)
  if (!sampleEntryRaw) return null
  const kind = handler === 'vide' ? 'video' : handler === 'soun' ? 'audio' : 'other'
  const trex = trexList.find((item) => item.trackId === trackId) ?? null
  return {
    trackId,
    kind,
    handler,
    timescale,
    width,
    height,
    sampleEntryRaw,
    trex,
  }
}

export function parseInitSegment(initBytes: Uint8Array): InitTrackInfo[] {
  const top = parseBoxList(initBytes, '初始化段')
  const moov = top.find((box) => box.type === 'moov')
  if (!moov) throw new Error('初始化段缺少 moov')
  const moovChildren = parseBoxList(moov.payload, 'moov')
  const trexList: InitTrexDefaults[] = []
  for (const box of moovChildren) {
    if (box.type !== 'mvex') continue
    for (const child of parseBoxList(box.payload, 'mvex')) {
      if (child.type !== 'trex') continue
      const parsed = parseTrex(child)
      if (parsed) trexList.push(parsed)
    }
  }
  const tracks: InitTrackInfo[] = []
  for (const box of moovChildren) {
    if (box.type !== 'trak') continue
    const parsed = parseInitTrak(box, trexList)
    if (parsed) tracks.push(parsed)
  }
  if (tracks.length === 0) throw new Error('初始化段未找到可用轨道')
  return tracks
}

export interface FragmentSample {
  duration: number
  size: number
  ctsOffset: number
  isSync: boolean
}

export interface ParsedTrackFragment {
  trackId: number
  baseDecodeTime: number
  samples: FragmentSample[]
}

function parseTfhd(payload: Uint8Array): {
  trackId: number
  defaultDuration?: number
  defaultSize?: number
  defaultFlags?: number
} {
  if (payload.byteLength < 8) throw new Error('tfhd 内容不完整')
  const flags = readU24(payload, 1)
  let cursor = 4
  const trackId = readU32(payload, cursor)
  cursor += 4
  if (flags & 0x000001) cursor += 8
  if (flags & 0x000002) cursor += 4
  const result: {
    trackId: number
    defaultDuration?: number
    defaultSize?: number
    defaultFlags?: number
  } = { trackId }
  if (flags & 0x000008) {
    result.defaultDuration = readU32(payload, cursor)
    cursor += 4
  }
  if (flags & 0x000010) {
    result.defaultSize = readU32(payload, cursor)
    cursor += 4
  }
  if (flags & 0x000020) {
    result.defaultFlags = readU32(payload, cursor)
    cursor += 4
  }
  if (cursor > payload.byteLength) throw new Error('tfhd 字段越界')
  return result
}

function parseTfdt(payload: Uint8Array): number {
  if (payload.byteLength < 8) throw new Error('tfdt 内容不完整')
  const version = payload[0] ?? 0
  if (version === 1) {
    if (payload.byteLength < 12) throw new Error('tfdt v1 内容不完整')
    return readU64Safe(payload, 4)
  }
  return readU32(payload, 4)
}

function parseTrun(
  payload: Uint8Array,
  trackId: number,
  defaults: {
    defaultDuration?: number
    defaultSize?: number
    defaultFlags?: number
  },
  trex: InitTrexDefaults | null,
  dtsStart: number,
): { samples: Array<FragmentSample & { dts: number }>; nextDts: number } {
  if (payload.byteLength < 8) throw new Error('trun 内容不完整')
  const version = payload[0] ?? 0
  const flags = readU24(payload, 1)
  let cursor = 4
  const sampleCount = readU32(payload, cursor)
  cursor += 4
  if (flags & 0x000001) cursor += 4
  let firstSampleFlags: number | null = null
  if (flags & 0x000004) {
    firstSampleFlags = readU32(payload, cursor)
    cursor += 4
  }
  const defaultDuration = defaults.defaultDuration ?? trex?.defaultSampleDuration ?? 0
  const defaultSize = defaults.defaultSize ?? trex?.defaultSampleSize ?? 0
  const defaultFlags = defaults.defaultFlags ?? trex?.defaultSampleFlags ?? 0
  const samples: Array<FragmentSample & { dts: number }> = []
  let dts = dtsStart
  for (let i = 0; i < sampleCount; i += 1) {
    let duration = defaultDuration
    let size = defaultSize
    let sampleFlags = defaultFlags
    let ctsOffset = 0
    if (flags & 0x000100) {
      duration = readU32(payload, cursor)
      cursor += 4
    }
    if (flags & 0x000200) {
      size = readU32(payload, cursor)
      cursor += 4
    }
    if (flags & 0x000400) {
      sampleFlags = readU32(payload, cursor)
      cursor += 4
    }
    if (flags & 0x000800) {
      ctsOffset = version === 0 ? readU32(payload, cursor) : readI32(payload, cursor)
      cursor += 4
    }
    if (i === 0 && firstSampleFlags !== null) sampleFlags = firstSampleFlags
    if (!Number.isInteger(duration) || duration <= 0) {
      throw new Error(`分片样本时长无效（track ${trackId}）`)
    }
    if (!Number.isInteger(size) || size <= 0) {
      throw new Error(`分片样本大小无效（track ${trackId}）`)
    }
    const isSync = (sampleFlags & 0x00010000) === 0
    samples.push({ duration, size, ctsOffset, isSync, dts })
    dts += duration
  }
  if (cursor > payload.byteLength) throw new Error('trun 字段越界')
  return { samples, nextDts: dts }
}

export function parseMoofForTrack(
  moofPayload: Uint8Array,
  targetTrackId: number,
  trex: InitTrexDefaults | null,
): ParsedTrackFragment {
  const children = parseBoxList(moofPayload, 'moof')
  for (const box of children) {
    if (box.type !== 'traf') continue
    const trafChildren = parseBoxList(box.payload, 'traf')
    const tfhdBox = trafChildren.find((item) => item.type === 'tfhd')
    if (!tfhdBox) continue
    const tfhd = parseTfhd(tfhdBox.payload)
    if (tfhd.trackId !== targetTrackId) continue
    const tfdtBox = trafChildren.find((item) => item.type === 'tfdt')
    const baseDecodeTime = tfdtBox ? parseTfdt(tfdtBox.payload) : 0
    const samples: FragmentSample[] = []
    let dts = baseDecodeTime
    for (const child of trafChildren) {
      if (child.type !== 'trun') continue
      const parsed = parseTrun(child.payload, tfhd.trackId, tfhd, trex, dts)
      for (const sample of parsed.samples) {
        samples.push({
          duration: sample.duration,
          size: sample.size,
          ctsOffset: sample.ctsOffset,
          isSync: sample.isSync,
        })
      }
      dts = parsed.nextDts
    }
    return { trackId: tfhd.trackId, baseDecodeTime, samples }
  }
  throw new Error(`moof 中未找到目标轨道 ${targetTrackId}`)
}

class RangeByteSource {
  private pending: Uint8Array = new Uint8Array(0)
  private pendingPos = 0
  private fetchOffset = 0
  private candidateIndex: number
  public consumed = 0

  constructor(
    private readonly urls: readonly string[],
    private readonly totalBytes: number,
    startCandidateIndex: number,
    private readonly signal: AbortSignal,
    private readonly onConsume?: (delta: number) => void,
  ) {
    this.candidateIndex = startCandidateIndex % urls.length
  }

  private async fill(): Promise<void> {
    if (this.pendingPos < this.pending.byteLength) return
    if (this.signal.aborted) throw new DOMException('已取消', 'AbortError')
    if (this.fetchOffset >= this.totalBytes) {
      throw new MediaDownloadError('FETCH_FAILED', '媒体输入流提前结束')
    }
    const end = Math.min(this.fetchOffset + MEDIA_CHUNK_SIZE - 1, this.totalBytes - 1)
    let chunk: Uint8Array | null = null
    let lastError: unknown = null
    let attempts = 0
    while (attempts < this.urls.length) {
      const index = (this.candidateIndex + attempts) % this.urls.length
      try {
        const fetched = await fetchRangeBytes(this.urls[index]!, this.fetchOffset, end, this.signal)
        chunk = fetched.bytes
        this.candidateIndex = index
        break
      } catch (error) {
        if (isAbortError(error)) throw error
        lastError = error
        attempts += 1
      }
    }
    if (!chunk) {
      throw new MediaDownloadError(
        'FETCH_FAILED',
        `流式拉取失败（位置 ${this.fetchOffset}，已尝试 ${this.urls.length} 条线路）：${errorMessageOf(lastError)}`,
      )
    }
    this.pending = chunk
    this.pendingPos = 0
    this.fetchOffset += chunk.byteLength
  }

  async readExact(length: number): Promise<Uint8Array> {
    if (length === 0) return new Uint8Array(0)
    const out = new Uint8Array(length)
    let written = 0
    while (written < length) {
      await this.fill()
      const take = Math.min(length - written, this.pending.byteLength - this.pendingPos)
      out.set(this.pending.subarray(this.pendingPos, this.pendingPos + take), written)
      this.pendingPos += take
      written += take
      this.consumed += take
      this.onConsume?.(take)
    }
    return out
  }

  async consumeExact(
    length: number,
    onSlice: (slice: Uint8Array) => Promise<void> | void,
  ): Promise<void> {
    let remaining = length
    while (remaining > 0) {
      await this.fill()
      const take = Math.min(remaining, this.pending.byteLength - this.pendingPos)
      const slice = this.pending.subarray(this.pendingPos, this.pendingPos + take)
      await onSlice(slice)
      this.pendingPos += take
      remaining -= take
      this.consumed += take
      this.onConsume?.(take)
    }
  }

  async consumeDiscard(length: number): Promise<void> {
    await this.consumeExact(length, () => {})
  }
}

class BufferedSinkWriter {
  private buffer: Uint8Array[] = []
  private bufferedBytes = 0
  public position = 0

  constructor(private readonly sink: SeekableSink) {}

  async write(chunk: Uint8Array): Promise<void> {
    if (chunk.byteLength === 0) return
    this.buffer.push(chunk)
    this.bufferedBytes += chunk.byteLength
    this.position += chunk.byteLength
    if (this.bufferedBytes >= OUTPUT_BUFFER_FLUSH_BYTES) await this.flush()
  }

  async flush(): Promise<void> {
    if (this.bufferedBytes === 0) return
    const merged =
      this.buffer.length === 1 ? this.buffer[0]! : concatBytes(this.buffer)
    this.buffer = []
    this.bufferedBytes = 0
    await this.sink.write(merged)
  }

  async seek(position: number): Promise<void> {
    await this.flush()
    await this.sink.seek(position)
    this.position = position
  }

  async close(): Promise<void> {
    await this.flush()
    await this.sink.close()
  }
}

interface OutputTrackData {
  kind: 'video' | 'audio'
  trackId: number
  timescale: number
  width: number
  height: number
  sampleEntryRaw: Uint8Array
  durations: number[]
  ctsOffsets: number[]
  sizes: number[]
  allSync: boolean
  syncSampleNumbers: number[]
  chunkOffsets: number[]
  chunkSampleCounts: number[]
  sampleCount: number
  decodeTicks: number
  chunkStartSecond: number
}

function createOutputTrackData(
  info: InitTrackInfo,
  kind: 'video' | 'audio',
  outputTrackId: number,
): OutputTrackData {
  return {
    kind,
    trackId: outputTrackId,
    timescale: info.timescale,
    width: info.width,
    height: info.height,
    sampleEntryRaw: info.sampleEntryRaw,
    durations: [],
    ctsOffsets: [],
    sizes: [],
    allSync: true,
    syncSampleNumbers: [],
    chunkOffsets: [],
    chunkSampleCounts: [],
    sampleCount: 0,
    decodeTicks: 0,
    chunkStartSecond: 0,
  }
}

function addOutputSample(
  track: OutputTrackData,
  sampleOffset: number,
  sample: FragmentSample,
): void {
  const sampleNumber = track.sampleCount + 1
  const startSecond = track.decodeTicks / track.timescale
  const needNewChunk =
    track.chunkOffsets.length === 0 || startSecond - track.chunkStartSecond >= 1
  if (needNewChunk) {
    track.chunkOffsets.push(sampleOffset)
    track.chunkSampleCounts.push(0)
    track.chunkStartSecond = startSecond
  }
  track.chunkSampleCounts[track.chunkSampleCounts.length - 1] =
    (track.chunkSampleCounts[track.chunkSampleCounts.length - 1] ?? 0) + 1
  track.durations.push(sample.duration)
  track.ctsOffsets.push(sample.ctsOffset)
  track.sizes.push(sample.size)
  if (sample.isSync) track.syncSampleNumbers.push(sampleNumber)
  else track.allSync = false
  track.sampleCount += 1
  track.decodeTicks += sample.duration
}

interface OutputStreamState {
  writer: BufferedSinkWriter
  initialized: boolean
  mdatOffset: number
  payloadStart: number
  ftypRaw: Uint8Array | null
}

async function initializeOutput(state: OutputStreamState): Promise<void> {
  if (state.initialized) return
  if (!state.ftypRaw) throw new Error('初始化段缺少 ftyp')
  await state.writer.write(state.ftypRaw)
  state.mdatOffset = state.writer.position
  const placeholder = concatBytes([u32(1), ascii4('mdat'), u64(0)])
  await state.writer.write(placeholder)
  state.payloadStart = state.writer.position
  state.initialized = true
}

async function streamTrackIntoOutput(args: {
  kind: 'video' | 'audio'
  outputTrackId: number
  urls: readonly string[]
  totalBytes: number
  candidateIndex: number
  signal: AbortSignal
  sink: SeekableSink
  state: OutputStreamState
  onConsume: (delta: number) => void
}): Promise<OutputTrackData> {
  const { kind, outputTrackId, urls, totalBytes, candidateIndex, signal, sink, state, onConsume } = args
  const source = new RangeByteSource(urls, totalBytes, candidateIndex, signal, onConsume)
  let processedBytes = 0
  let initBytesParts: Uint8Array[] = []
  let trackInfo: InitTrackInfo | null = null
  let outputTrack: OutputTrackData | null = null
  let pendingFragment: ParsedTrackFragment | null = null
  let sawFragment = false

  while (processedBytes < totalBytes) {
    if (signal.aborted) throw new DOMException('已取消', 'AbortError')
    const boxStart = processedBytes
    const header = await source.readExact(8)
    processedBytes += 8
    let size = readU32(header, 0)
    const type = readFourCC(header, 4)
    let headerRaw = header
    if (size === 1) {
      const extended = await source.readExact(8)
      processedBytes += 8
      size = readU64Safe(extended, 0)
      headerRaw = concatBytes([header, extended])
    } else if (size === 0) {
      size = totalBytes - boxStart
    }
    if (!Number.isSafeInteger(size) || size < headerRaw.byteLength || boxStart + size > totalBytes) {
      throw new Error(`输入流 ${type} 盒长度无效`)
    }
    const payloadSize = size - headerRaw.byteLength

    if (type === 'ftyp') {
      const payload = await source.readExact(payloadSize)
      processedBytes += payloadSize
      const raw = concatBytes([headerRaw, payload])
      if (!state.ftypRaw) state.ftypRaw = raw
      initBytesParts.push(raw)
      continue
    }
    if (type === 'moov') {
      if (processedBytes + payloadSize > totalBytes) throw new Error('moov 盒超出输入长度')
      if (payloadSize > 8 * 1024 * 1024) throw new Error('初始化 moov 体积异常')
      const payload = await source.readExact(payloadSize)
      processedBytes += payloadSize
      const raw = concatBytes([headerRaw, payload])
      initBytesParts.push(raw)
      const tracks = parseInitSegment(concatBytes(initBytesParts))
      const matched = tracks.find((track) => track.kind === kind)
      if (!matched) {
        throw new Error(`初始化段未找到${kind === 'video' ? '视频' : '音频'}轨`)
      }
      trackInfo = matched
      outputTrack = createOutputTrackData(matched, kind, outputTrackId)
      initBytesParts = []
      continue
    }
    if (type === 'moof') {
      if (!trackInfo) throw new Error('moof 出现在初始化段之前')
      if (payloadSize > 4 * 1024 * 1024) throw new Error('moof 体积异常')
      const payload = await source.readExact(payloadSize)
      processedBytes += payloadSize
      pendingFragment = parseMoofForTrack(payload, trackInfo.trackId, trackInfo.trex)
      sawFragment = true
      continue
    }
    if (type === 'mdat') {
      if (!pendingFragment || !outputTrack) {
        await source.consumeDiscard(payloadSize)
        processedBytes += payloadSize
        continue
      }
      if (!state.initialized) await initializeOutput(state)
      let consumedSamples = 0
      for (const sample of pendingFragment.samples) {
        if (signal.aborted) throw new DOMException('已取消', 'AbortError')
        const sampleOffset = state.writer.position
        await source.consumeExact(sample.size, async (slice) => {
          await state.writer.write(slice)
        })
        consumedSamples += sample.size
        addOutputSample(outputTrack, sampleOffset, sample)
      }
      if (consumedSamples > payloadSize) {
        throw new Error('mdat 载荷小于样本大小总和')
      }
      const remaining = payloadSize - consumedSamples
      if (remaining > 0) await source.consumeDiscard(remaining)
      processedBytes += payloadSize
      pendingFragment = null
      continue
    }

    await source.consumeDiscard(payloadSize)
    processedBytes += payloadSize
  }

  if (!sawFragment || !outputTrack) {
    throw new Error('输入流不是可流式 remux 的分片 MP4（未发现 moof 分片）')
  }
  if (outputTrack.sampleCount === 0) throw new Error('输入流未解析到有效媒体样本')
  return outputTrack
}

function runLength(values: readonly number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = []
  for (const value of values) {
    const last = runs[runs.length - 1]
    if (last && last[1] === value) last[0] += 1
    else runs.push([1, value])
  }
  return runs
}

function buildStsd(entryRaw: Uint8Array): Uint8Array {
  const body = concatBytes([u32(1), entryRaw])
  return makeFullBox('stsd', 0, 0, body)
}

function buildStts(durations: readonly number[]): Uint8Array {
  const runs = runLength(durations)
  const body = new Uint8Array(4 + runs.length * 8)
  const view = new DataView(body.buffer)
  view.setUint32(0, runs.length)
  runs.forEach(([count, delta], index) => {
    view.setUint32(4 + index * 8, count)
    view.setUint32(8 + index * 8, delta)
  })
  return makeFullBox('stts', 0, 0, body)
}

function buildCtts(offsets: readonly number[]): Uint8Array | null {
  if (!offsets.some((value) => value !== 0)) return null
  const signed = offsets.some((value) => value < 0)
  const runs = runLength(offsets)
  const body = new Uint8Array(4 + runs.length * 8)
  const view = new DataView(body.buffer)
  view.setUint32(0, runs.length)
  runs.forEach(([count, value], index) => {
    view.setUint32(4 + index * 8, count)
    if (signed) view.setInt32(8 + index * 8, value)
    else view.setUint32(8 + index * 8, value)
  })
  return makeFullBox('ctts', signed ? 1 : 0, 0, body)
}

function buildStsc(chunkSampleCounts: readonly number[]): Uint8Array {
  const entries: Array<[number, number]> = []
  chunkSampleCounts.forEach((count, index) => {
    const last = entries[entries.length - 1]
    if (!last || last[1] !== count) entries.push([index + 1, count])
  })
  const body = new Uint8Array(4 + entries.length * 12)
  const view = new DataView(body.buffer)
  view.setUint32(0, entries.length)
  entries.forEach(([firstChunk, samplesPerChunk], index) => {
    const offset = 4 + index * 12
    view.setUint32(offset, firstChunk)
    view.setUint32(offset + 4, samplesPerChunk)
    view.setUint32(offset + 8, 1)
  })
  return makeFullBox('stsc', 0, 0, body)
}

function buildStsz(sizes: readonly number[]): Uint8Array {
  const body = new Uint8Array(8 + sizes.length * 4)
  const view = new DataView(body.buffer)
  view.setUint32(0, 0)
  view.setUint32(4, sizes.length)
  sizes.forEach((size, index) => view.setUint32(8 + index * 4, size))
  return makeFullBox('stsz', 0, 0, body)
}

function buildCo64(chunkOffsets: readonly number[]): Uint8Array {
  const encoded = encodeCo64Offsets(chunkOffsets)
  const body = new Uint8Array(4 + encoded.byteLength)
  new DataView(body.buffer).setUint32(0, chunkOffsets.length)
  body.set(encoded, 4)
  return makeFullBox('co64', 0, 0, body)
}

function buildStss(syncNumbers: readonly number[]): Uint8Array {
  const body = new Uint8Array(4 + syncNumbers.length * 4)
  const view = new DataView(body.buffer)
  view.setUint32(0, syncNumbers.length)
  syncNumbers.forEach((number, index) => view.setUint32(4 + index * 4, number))
  return makeFullBox('stss', 0, 0, body)
}

function buildStbl(track: OutputTrackData): Uint8Array {
  const parts: Uint8Array[] = [buildStsd(track.sampleEntryRaw), buildStts(track.durations)]
  const ctts = buildCtts(track.ctsOffsets)
  if (ctts) parts.push(ctts)
  parts.push(buildStsc(track.chunkSampleCounts))
  parts.push(buildStsz(track.sizes))
  parts.push(buildCo64(track.chunkOffsets))
  if (!track.allSync) {
    parts.push(buildStss(track.syncSampleNumbers))
  }
  return makeBox('stbl', ...parts)
}

function buildHdlr(kind: 'video' | 'audio'): Uint8Array {
  const handler = kind === 'video' ? 'vide' : 'soun'
  const name = kind === 'video' ? 'VideoHandler' : 'SoundHandler'
  const nameBytes = new Uint8Array(name.length + 1)
  for (let i = 0; i < name.length; i += 1) nameBytes[i] = name.charCodeAt(i)
  const body = concatBytes([
    u32(0),
    ascii4(handler),
    u32(0),
    u32(0),
    u32(0),
    nameBytes,
  ])
  return makeFullBox('hdlr', 0, 0, body)
}

function buildMinf(track: OutputTrackData): Uint8Array {
  const mediaHeader =
    track.kind === 'video'
      ? makeFullBox('vmhd', 0, 1, concatBytes([u16(0), u16(0), u16(0), u16(0)]))
      : makeFullBox('smhd', 0, 0, concatBytes([u16(0), u16(0)]))
  const urlBox = makeFullBox('url ', 0, 1, new Uint8Array(0))
  const dref = makeFullBox('dref', 0, 0, concatBytes([u32(1), urlBox]))
  const dinf = makeBox('dinf', dref)
  const stbl = buildStbl(track)
  return makeBox('minf', mediaHeader, dinf, stbl)
}

function buildMdhd(track: OutputTrackData): Uint8Array {
  const body = new Uint8Array(32)
  const view = new DataView(body.buffer)
  view.setBigUint64(0, 0n)
  view.setBigUint64(8, 0n)
  view.setUint32(16, track.timescale)
  view.setBigUint64(20, BigInt(track.decodeTicks))
  view.setUint16(28, 0x55c4)
  view.setUint16(30, 0)
  return makeFullBox('mdhd', 1, 0, body)
}

function buildTkhd(track: OutputTrackData, movieDuration: number): Uint8Array {
  const body = new Uint8Array(92)
  const view = new DataView(body.buffer)
  view.setBigUint64(0, 0n)
  view.setBigUint64(8, 0n)
  view.setUint32(16, track.trackId)
  view.setUint32(20, 0)
  view.setBigUint64(24, BigInt(movieDuration))
  view.setUint32(32, 0)
  view.setUint32(36, 0)
  view.setUint16(40, 0)
  view.setUint16(42, 0)
  view.setUint16(44, track.kind === 'video' ? 0 : 0x0100)
  view.setUint16(46, 0)
  IDENTITY_MATRIX.forEach((value, index) => view.setUint32(48 + index * 4, value))
  const widthFixed = track.kind === 'video' ? Math.round(track.width) * 65536 : 0
  const heightFixed = track.kind === 'video' ? Math.round(track.height) * 65536 : 0
  view.setUint32(84, widthFixed)
  view.setUint32(88, heightFixed)
  return makeFullBox('tkhd', 1, 7, body)
}

function buildMvhd(totalMovieDuration: number, trackCount: number): Uint8Array {
  const body = new Uint8Array(108)
  const view = new DataView(body.buffer)
  view.setBigUint64(0, 0n)
  view.setBigUint64(8, 0n)
  view.setUint32(16, MOVIE_TIMESCALE)
  view.setBigUint64(20, BigInt(totalMovieDuration))
  view.setUint32(28, 0x00010000)
  view.setUint16(32, 0x0100)
  view.setUint16(34, 0)
  view.setUint32(36, 0)
  view.setUint32(40, 0)
  IDENTITY_MATRIX.forEach((value, index) => view.setUint32(44 + index * 4, value))
  for (let i = 0; i < 6; i += 1) view.setUint32(80 + i * 4, 0)
  view.setUint32(104, trackCount + 1)
  return makeFullBox('mvhd', 1, 0, body)
}

function buildMoov(tracks: readonly OutputTrackData[]): Uint8Array {
  const movieDurations = tracks.map((track) =>
    Math.ceil((track.decodeTicks / track.timescale) * MOVIE_TIMESCALE),
  )
  const totalMovieDuration = Math.max(1, ...movieDurations)
  const parts: Uint8Array[] = [buildMvhd(totalMovieDuration, tracks.length)]
  tracks.forEach((track, index) => {
    const movieDuration = movieDurations[index] ?? 0
    const mdia = makeBox(
      'mdia',
      buildMdhd(track),
      buildHdlr(track.kind),
      buildMinf(track),
    )
    const trak = makeBox('trak', buildTkhd(track, movieDuration), mdia)
    parts.push(trak)
  })
  return makeBox('moov', ...parts)
}

export interface StreamTrackInput {
  urls: readonly string[]
}

export interface StreamRemuxProgress {
  phase: 'fetching' | 'finalizing' | 'done'
  loadedBytes: number
  totalBytes: number
  speedBps: number
}

export interface StreamRemuxOptions {
  video: StreamTrackInput
  audio?: StreamTrackInput | null
  sink: SeekableSink
  signal?: AbortSignal
  onProgress?: (progress: StreamRemuxProgress) => void
}

export interface StreamRemuxResult {
  videoSamples: number
  audioSamples: number
  outputBytes: number
}

export async function streamRemuxToSink(
  options: StreamRemuxOptions,
): Promise<StreamRemuxResult> {
  const { video, audio, sink, onProgress } = options
  const signal = options.signal ?? new AbortController().signal
  let closed = false
  try {
    if (signal.aborted) throw new DOMException('已取消', 'AbortError')
    if (!video || video.urls.length === 0) {
      throw new MediaDownloadError('FETCH_FAILED', '没有可用的视频线路')
    }
    if (audio && audio.urls.length === 0) {
      throw new MediaDownloadError('FETCH_FAILED', '没有可用的音频线路')
    }

    const videoProbe = await fetchSourceSizeWithFailover(video.urls, signal)
    const audioProbe = audio ? await fetchSourceSizeWithFailover(audio.urls, signal) : null
    const totalInputBytes = videoProbe.totalBytes + (audioProbe?.totalBytes ?? 0)
    const startedAt = performance.now()
    let loadedInputBytes = 0
    let lastProgressAt = 0
    const emitFetching = (force = false) => {
      const now = performance.now()
      if (!force && now - lastProgressAt < 120) return
      lastProgressAt = now
      const elapsed = (now - startedAt) / 1000
      onProgress?.({
        phase: 'fetching',
        loadedBytes: loadedInputBytes,
        totalBytes: totalInputBytes,
        speedBps: elapsed > 0.05 ? loadedInputBytes / elapsed : 0,
      })
    }
    const onConsume = (delta: number) => {
      loadedInputBytes += delta
      emitFetching()
    }

    const writer = new BufferedSinkWriter(sink)
    const state: OutputStreamState = {
      writer,
      initialized: false,
      mdatOffset: 0,
      payloadStart: 0,
      ftypRaw: null,
    }

    const videoTrack = await streamTrackIntoOutput({
      kind: 'video',
      outputTrackId: 1,
      urls: video.urls,
      totalBytes: videoProbe.totalBytes,
      candidateIndex: videoProbe.candidateIndex,
      signal,
      sink,
      state,
      onConsume,
    })
    const outputTracks: OutputTrackData[] = [videoTrack]
    if (audio && audioProbe) {
      const audioTrack = await streamTrackIntoOutput({
        kind: 'audio',
        outputTrackId: 2,
        urls: audio.urls,
        totalBytes: audioProbe.totalBytes,
        candidateIndex: audioProbe.candidateIndex,
        signal,
        sink,
        state,
        onConsume,
      })
      outputTracks.push(audioTrack)
    }
    if (!state.initialized) throw new Error('未写入任何媒体样本')
    emitFetching(true)
    onProgress?.({
      phase: 'finalizing',
      loadedBytes: totalInputBytes,
      totalBytes: totalInputBytes,
      speedBps: 0,
    })

    await writer.flush()
    const endPosition = writer.position
    const payloadBytes = endPosition - state.payloadStart
    const mdatTotalSize = 16 + payloadBytes
    if (!Number.isSafeInteger(mdatTotalSize)) throw new Error('mdat 总长度无效')
    await writer.seek(state.mdatOffset + 8)
    await writer.write(u64(mdatTotalSize))
    await writer.seek(endPosition)
    const moov = buildMoov(outputTracks)
    await writer.write(moov)
    const outputBytes = writer.position
    await writer.close()
    closed = true
    onProgress?.({
      phase: 'done',
      loadedBytes: totalInputBytes,
      totalBytes: totalInputBytes,
      speedBps: 0,
    })
    return {
      videoSamples: videoTrack.sampleCount,
      audioSamples: outputTracks[1]?.sampleCount ?? 0,
      outputBytes,
    }
  } catch (error) {
    if (!closed) {
      try {
        await sink.abort()
      } catch {
        // 中止时忽略清理错误。
      }
    }
    if (isAbortError(error) || signal.aborted) {
      throw new DOMException('已取消', 'AbortError')
    }
    if (error instanceof MediaDownloadError) throw error
    throw new MediaDownloadError(
      'MUX_FAILED',
      `流式 remux 失败：${errorMessageOf(error)}`,
    )
  }
}
