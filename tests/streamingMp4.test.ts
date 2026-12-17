import { describe, expect, test } from 'bun:test'
import MP4Box from 'mp4box'
import * as fs from 'node:fs'
import {
  decodeCo64Offsets,
  encodeCo64Offsets,
  parseInitSegment,
  parseMoofForTrack,
  streamRemuxToSink,
  type SeekableSink,
} from '../src/core/media/streamingMp4'
import {
  muxTracksToMp4,
  parseBoxList,
  type RawBox,
} from '../src/core/media/mp4Mux'

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0)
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
  new DataView(out.buffer).setUint16(0, value)
  return out
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4)
  new DataView(out.buffer).setUint32(0, value >>> 0)
  return out
}

function ascii(value: string): Uint8Array {
  const out = new Uint8Array(4)
  for (let i = 0; i < 4; i += 1) out[i] = value.charCodeAt(i)
  return out
}

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const payload = concat(parts)
  return concat([u32(8 + payload.byteLength), ascii(type), payload])
}

function fullBox(type: string, version: number, flags: number, body: Uint8Array): Uint8Array {
  const header = new Uint8Array(4)
  header[0] = version
  header[1] = (flags >> 16) & 0xff
  header[2] = (flags >> 8) & 0xff
  header[3] = flags & 0xff
  return box(type, header, body)
}

function makeInit(kind: 'video' | 'audio'): Uint8Array {
  const isVideo = kind === 'video'
  const trackId = isVideo ? 1 : 2
  const timescale = isVideo ? 1000 : 48000
  const defaultDuration = isVideo ? 1000 : 48000
  const defaultFlags = isVideo ? 0x10000 : 0
  const entryType = isVideo ? 'avc1' : 'mp4a'
  const sampleEntry = box(entryType, new Uint8Array(isVideo ? 70 : 20).fill(1))
  const stsd = fullBox('stsd', 0, 0, concat([u32(1), sampleEntry]))
  const stbl = box('stbl', stsd)
  const minf = box('minf', stbl)
  const mdhd = fullBox(
    'mdhd',
    0,
    0,
    concat([u32(0), u32(0), u32(timescale), u32(defaultDuration * 4), u16(0x55c4), u16(0)]),
  )
  const hdlr = fullBox(
    'hdlr',
    0,
    0,
    concat([u32(0), ascii(isVideo ? 'vide' : 'soun'), u32(0), u32(0), u32(0), new Uint8Array([72, 0])]),
  )
  const mdia = box('mdia', mdhd, hdlr, minf)
  const matrix = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].map(u32)
  const tkhdBody = concat([
    u32(0),
    u32(0),
    u32(trackId),
    u32(0),
    u32(defaultDuration * 4),
    u32(0),
    u32(0),
    u16(0),
    u16(0),
    u16(isVideo ? 0 : 0x0100),
    u16(0),
    ...matrix,
    u32(isVideo ? 320 * 65536 : 0),
    u32(isVideo ? 180 * 65536 : 0),
  ])
  const trak = box('trak', fullBox('tkhd', 0, 7, tkhdBody), mdia)
  const trex = fullBox(
    'trex',
    0,
    0,
    concat([u32(trackId), u32(1), u32(defaultDuration), u32(0), u32(defaultFlags)]),
  )
  const mvex = box('mvex', trex)
  const moov = box('moov', trak, mvex)
  const ftyp = box('ftyp', concat([ascii('isom'), u32(0), ascii('isom'), ascii('iso2')]))
  return concat([ftyp, moov])
}

function makeFragment(
  trackId: number,
  sequence: number,
  baseDecodeTime: number,
  samples: Array<{ payload: Uint8Array; ctsOffset: number; sync: boolean }>,
): Uint8Array {
  const tfhd = fullBox('tfhd', 0, 0x020000, u32(trackId))
  const tfdt = fullBox('tfdt', 0, 0, u32(baseDecodeTime))
  const sampleParts: Uint8Array[] = [u32(samples.length)]
  for (const sample of samples) {
    sampleParts.push(
      u32(sample.payload.byteLength),
      u32(sample.sync ? 0 : 0x00010000),
      u32(sample.ctsOffset),
    )
  }
  const trun = fullBox('trun', 0, 0x000200 | 0x000400 | 0x000800, concat(sampleParts))
  const traf = box('traf', tfhd, tfdt, trun)
  const mfhd = fullBox('mfhd', 0, 0, u32(sequence))
  const moof = box('moof', mfhd, traf)
  const mdat = box('mdat', ...samples.map((sample) => sample.payload))
  return concat([moof, mdat])
}

class FileSeekableSink implements SeekableSink {
  private fd: number | null
  private position = 0
  public aborted = false
  public closed = false

  constructor(readonly filePath: string) {
    this.fd = fs.openSync(filePath, 'w+')
  }

  async write(chunk: Uint8Array): Promise<void> {
    if (this.fd === null) throw new Error('文件已关闭')
    let written = 0
    while (written < chunk.byteLength) {
      const count = fs.writeSync(
        this.fd,
        chunk,
        written,
        chunk.byteLength - written,
        this.position,
      )
      if (count <= 0) throw new Error('本地文件写入失败')
      written += count
      this.position += count
    }
  }

  async seek(position: number): Promise<void> {
    this.position = position
  }

  async close(): Promise<void> {
    if (this.fd !== null) {
      fs.closeSync(this.fd)
      this.fd = null
    }
    this.closed = true
  }

  async abort(): Promise<void> {
    this.aborted = true
    if (this.fd !== null) {
      try {
        fs.closeSync(this.fd)
      } catch {
        // 忽略重复关闭。
      }
      this.fd = null
    }
    try {
      if (fs.existsSync(this.filePath)) fs.unlinkSync(this.filePath)
    } catch {
      // 忽略清理失败。
    }
  }
}

function bytesOf(values: number[]): Uint8Array {
  return new Uint8Array(values)
}

function createMockFetch(
  files: Record<string, Uint8Array>,
  onCall?: (callCount: number, controller: AbortController) => boolean,
) {
  let callCount = 0
  const originalFetch = globalThis.fetch
  const abortController = new AbortController()
  const mock = (async (input: unknown, init?: RequestInit) => {
    callCount += 1
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : String(input)
    const file = files[url]
    if (!file) return new Response(null, { status: 404 })
    if (onCall?.(callCount, abortController)) {
      abortController.abort()
      throw new DOMException('Aborted', 'AbortError')
    }
    const headers = new Headers(init?.headers)
    const range = headers.get('range') ?? ''
    const match = /^bytes=(\d+)-(\d+)$/.exec(range)
    if (!match) return new Response(null, { status: 400 })
    const start = Number(match[1])
    const requestedEnd = Number(match[2])
    const end = Math.min(requestedEnd, file.byteLength - 1)
    const slice = file.slice(start, end + 1)
    return new Response(slice, {
      status: 206,
      headers: {
        'content-range': `bytes ${start}-${end}/${file.byteLength}`,
      },
    })
  }) as typeof fetch
  return {
    mock,
    abortController,
    install() {
      globalThis.fetch = mock
    },
    restore() {
      globalThis.fetch = originalFetch
    },
  }
}

function findChild(children: RawBox[], type: string): RawBox | undefined {
  return children.find((child) => child.type === type)
}

function findPath(boxes: RawBox[], path: string[]): RawBox | null {
  let currentList = boxes
  for (let index = 0; index < path.length; index += 1) {
    const type = path[index]!
    const found = currentList.find((item) => item.type === type)
    if (!found) return null
    if (index === path.length - 1) return found
    currentList = parseBoxList(found.payload, type)
  }
  return null
}

function readU32(data: Uint8Array, offset: number): number {
  return new DataView(data.buffer, data.byteOffset + offset, 4).getUint32(0)
}

describe('co64 64 位偏移编解码', () => {
  test('支持超过 4GB 的偏移值往返', () => {
    const offsets = [0, 4_294_967_296, 5_000_000_000, 9_007_199_254_740_991]
    const encoded = encodeCo64Offsets(offsets)
    expect(encoded.byteLength).toBe(32)
    expect(decodeCo64Offsets(encoded)).toEqual(offsets)
    expect(() => decodeCo64Offsets(new Uint8Array(7))).toThrow()
  })
})

describe('流式 MP4 remux（SeekableSink）', () => {
  test('真实本地临时文件：ftyp + 64 位 mdat 回填 + v1 时长与 co64 moov', async () => {
    const videoUrl = 'https://cdn.example.test/stream-video.m4s'
    const audioUrl = 'https://cdn.example.test/stream-audio.m4s'
    const videoPayloads = [
      bytesOf([1, 2, 3]),
      bytesOf([4, 5, 6, 7]),
      bytesOf([8, 9]),
      bytesOf([10, 11, 12, 13, 14]),
    ]
    const audioPayloads = [
      bytesOf([21, 22]),
      bytesOf([23, 24, 25]),
      bytesOf([26]),
      bytesOf([27, 28, 29, 30]),
    ]
    const videoFile = concat([
      makeInit('video'),
      makeFragment(1, 1, 0, [
        { payload: videoPayloads[0]!, ctsOffset: 0, sync: true },
        { payload: videoPayloads[1]!, ctsOffset: 100, sync: false },
      ]),
      makeFragment(1, 2, 2000, [
        { payload: videoPayloads[2]!, ctsOffset: 0, sync: true },
        { payload: videoPayloads[3]!, ctsOffset: 0, sync: false },
      ]),
    ])
    const audioFile = concat([
      makeInit('audio'),
      makeFragment(2, 1, 0, [
        { payload: audioPayloads[0]!, ctsOffset: 0, sync: true },
        { payload: audioPayloads[1]!, ctsOffset: 0, sync: true },
      ]),
      makeFragment(2, 2, 96000, [
        { payload: audioPayloads[2]!, ctsOffset: 0, sync: true },
        { payload: audioPayloads[3]!, ctsOffset: 0, sync: true },
      ]),
    ])

    // 初始化段与 moof 解析自检，保证 fixture 和引擎使用同一套盒结构。
    const initTracks = parseInitSegment(makeInit('video'))
    expect(initTracks[0]?.kind).toBe('video')
    expect(initTracks[0]?.timescale).toBe(1000)
    const firstMoofBytes = videoFile.slice(
      makeInit('video').byteLength,
      makeInit('video').byteLength + 8 + readU32(
        videoFile,
        makeInit('video').byteLength,
      ) - 8,
    )
    const moofBox = parseBoxList(firstMoofBytes, 'moof')[0]!
    const fragment = parseMoofForTrack(moofBox.payload, 1, initTracks[0]!.trex)
    expect(fragment.samples).toHaveLength(2)
    expect(fragment.samples[0]?.isSync).toBe(true)
    expect(fragment.samples[1]?.ctsOffset).toBe(100)

    const tmpPath = `.tmp-stream-${Date.now()}-${Math.floor(Math.random() * 1e6)}.mp4`
    const sink = new FileSeekableSink(tmpPath)
    const fetchMock = createMockFetch({ [videoUrl]: videoFile, [audioUrl]: audioFile })
    fetchMock.install()
    try {
      const result = await streamRemuxToSink({
        video: { urls: [videoUrl] },
        audio: { urls: [audioUrl] },
        sink,
      })
      expect(result.videoSamples).toBe(4)
      expect(result.audioSamples).toBe(4)

      const output = fs.readFileSync(tmpPath)
      expect(output.byteLength).toBeGreaterThan(0)
      const top = parseBoxList(output, '输出 MP4')
      expect(top.map((item) => item.type)).toEqual(['ftyp', 'mdat', 'moov'])
      const ftyp = top[0]!
      const mdat = top[1]!
      const moov = top[2]!
      // 16 字节 64 位 mdat 头：size=1 + 'mdat' + largesize。
      expect(readU32(mdat.raw, 0)).toBe(1)
      expect(String.fromCharCode(...mdat.raw.slice(4, 8))).toBe('mdat')
      const mdatLargeSize = Number(
        new DataView(mdat.raw.buffer, mdat.raw.byteOffset + 8, 8).getBigUint64(0),
      )
      expect(mdatLargeSize).toBe(mdat.raw.byteLength)
      expect(mdatLargeSize).toBe(16 + mdat.payload.byteLength)
      expect(mdat.payload).toEqual(concat([...videoPayloads, ...audioPayloads]))

      const moovChildren = parseBoxList(moov.payload, 'moov')
      const mvhd = findChild(moovChildren, 'mvhd')!
      expect(mvhd.payload[0]).toBe(1)
      const traks = moovChildren.filter((item) => item.type === 'trak')
      expect(traks).toHaveLength(2)
      const expectedSampleSizes = [
        { samples: videoPayloads, totalBefore: 0 },
        { samples: audioPayloads, totalBefore: videoPayloads.reduce((sum, p) => sum + p.byteLength, 0) },
      ]
      traks.forEach((trak, index) => {
        const trakChildren = parseBoxList(trak.payload, 'trak')
        const tkhd = findChild(trakChildren, 'tkhd')!
        expect(tkhd.payload[0]).toBe(1)
        const mdhd = findPath(trakChildren, ['mdia', 'mdhd'])!
        expect(mdhd.payload[0]).toBe(1)
        const stbl = findPath(trakChildren, ['mdia', 'minf', 'stbl'])!
        const stblChildren = parseBoxList(stbl.payload, 'stbl')
        expect(stblChildren.some((item) => item.type === 'co64')).toBe(true)
        expect(stblChildren.some((item) => item.type === 'stco')).toBe(false)
        const co64 = findChild(stblChildren, 'co64')!
        const entryCount = readU32(co64.payload, 4)
        expect(entryCount).toBe(4)
        const offsets = decodeCo64Offsets(co64.payload.subarray(8))
        expect(offsets).toHaveLength(4)
        const payloadBase = ftyp.raw.byteLength + 16
        const expected = expectedSampleSizes[index]!
        let running = expected.totalBefore
        offsets.forEach((offset, sampleIndex) => {
          expect(offset).toBe(payloadBase + running)
          const size = expected.samples[sampleIndex]!.byteLength
          expect(mdat.payload.subarray(running, running + size)).toEqual(expected.samples[sampleIndex]!)
          running += size
        })
        const stsz = findChild(stblChildren, 'stsz')!
        expect(readU32(stsz.payload, 8)).toBe(4)
      })
      expect(sink.closed).toBe(true)
    } finally {
      fetchMock.restore()
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
      } catch {
        // 忽略测试清理错误。
      }
    }
  })

  test('取消时中止在途 fetch 并调用 sink.abort() 清理半成品', async () => {
    const videoUrl = 'https://cdn.example.test/abort-video.m4s'
    const audioUrl = 'https://cdn.example.test/abort-audio.m4s'
    const videoFile = concat([
      makeInit('video'),
      makeFragment(1, 1, 0, [{ payload: bytesOf([1, 2, 3]), ctsOffset: 0, sync: true }]),
    ])
    const audioFile = concat([
      makeInit('audio'),
      makeFragment(2, 1, 0, [{ payload: bytesOf([4, 5]), ctsOffset: 0, sync: true }]),
    ])
    const tmpPath = `.tmp-stream-abort-${Date.now()}-${Math.floor(Math.random() * 1e6)}.mp4`
    const sink = new FileSeekableSink(tmpPath)
    const fetchMock = createMockFetch(
      { [videoUrl]: videoFile, [audioUrl]: audioFile },
      (callCount, controller) => {
        // 调用 1/2 为音视频大小探测，调用 3 为视频首个 Range 分片。
        if (callCount === 3) {
          controller.abort()
          return true
        }
        return false
      },
    )
    fetchMock.install()
    try {
      let caught: unknown = null
      try {
        await streamRemuxToSink({
          video: { urls: [videoUrl] },
          audio: { urls: [audioUrl] },
          sink,
          signal: fetchMock.abortController.signal,
        })
      } catch (error) {
        caught = error
      }
      expect(caught instanceof DOMException && caught.name === 'AbortError').toBe(true)
      expect(sink.aborted).toBe(true)
      expect(fs.existsSync(tmpPath)).toBe(false)
    } finally {
      fetchMock.restore()
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
      } catch {
        // 忽略测试清理错误。
      }
    }
  })
})

function makeProgressiveVideoTrack(): ArrayBuffer {
  const file = MP4Box.createFile()
  const avcConfig = new Uint8Array([
    1, 0x42, 0x00, 0x1e, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x42, 0x00, 0x1e, 0x01, 0x00, 0x02,
    0x68, 0xce,
  ])
  const trackId = file.addTrack({
    type: 'avc1',
    hdlr: 'vide',
    timescale: 1000,
    width: 320,
    height: 180,
    avcDecoderConfigRecord: avcConfig.buffer,
  })
  if (trackId == null) throw new Error('构造测试视频轨失败')
  for (let index = 0; index < 4; index += 1) {
    file.addSample(trackId, new Uint8Array(10 + index).fill(0x41 + index), {
      duration: 1000,
      cts: index * 1000 + 100,
      dts: index * 1000,
      is_sync: index === 0,
    })
  }
  return file.getBuffer()
}

describe('切片混流时间戳归零', () => {
  test('裁剪尾部样本并消除首帧 CTS 偏移，输出无 ctts 的短 MP4', async () => {
    const input = makeProgressiveVideoTrack()
    const output = await muxTracksToMp4(input, null, undefined, {
      slice: { startSec: 0, endSec: 2.5 },
    })
    const top = parseBoxList(output, '切片输出')
    expect(top.map((item) => item.type)).toEqual(['ftyp', 'moov', 'mdat'])
    const moov = top.find((item) => item.type === 'moov')!
    const moovChildren = parseBoxList(moov.payload, 'moov')
    const mvhd = findChild(moovChildren, 'mvhd')!
    const mvhdVersion = mvhd.payload[0]!
    const duration =
      mvhdVersion === 1
        ? Number(
            new DataView(mvhd.payload.buffer, mvhd.payload.byteOffset + 24, 8).getBigUint64(0),
          )
        : new DataView(mvhd.payload.buffer, mvhd.payload.byteOffset + 16, 4).getUint32(0)
    expect(duration).toBe(3000)
    const stbl = findPath(moovChildren, ['trak', 'mdia', 'minf', 'stbl'])!
    const stblChildren = parseBoxList(stbl.payload, 'stbl')
    expect(stblChildren.some((item) => item.type === 'ctts')).toBe(false)
    const stts = findChild(stblChildren, 'stts')!
    expect(readU32(stts.payload, 4)).toBe(1)
    expect(readU32(stts.payload, 8)).toBe(3)
    expect(readU32(stts.payload, 12)).toBe(1000)
    const stsz = findChild(stblChildren, 'stsz')!
    expect(readU32(stsz.payload, 8)).toBe(3)
  })
})
