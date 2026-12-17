import { describe, expect, test } from 'bun:test'
import MP4Box, { type MP4Info } from 'mp4box'
import {
  getTopLevelMoovTimescale,
  listTopLevelBoxTypes,
  muxTracksToMp4,
  parseBoxList,
} from '../src/core/media/mp4Mux'

function avcConfigRecord(): ArrayBuffer {
  // 最小 AVCDecoderConfigurationRecord：包含 1 个 SPS 与 1 个 PPS。
  const bytes = new Uint8Array([
    1, 0x42, 0x00, 0x1e, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x42, 0x00, 0x1e, 0x01, 0x00, 0x02,
    0x68, 0xce,
  ])
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function buildSyntheticTrack(kind: 'video' | 'audio'): ArrayBuffer {
  const file = MP4Box.createFile()
  const trackId =
    kind === 'video'
      ? file.addTrack({
          type: 'avc1',
          hdlr: 'vide',
          timescale: 90000,
          width: 320,
          height: 180,
          avcDecoderConfigRecord: avcConfigRecord(),
        })
      : file.addTrack({
          type: 'mp4a',
          hdlr: 'soun',
          timescale: 48000,
          channel_count: 2,
          samplerate: 48000,
          samplesize: 16,
        })
  if (trackId == null) throw new Error('构造合成轨道失败')
  if (kind === 'video') {
    for (let index = 0; index < 3; index += 1) {
      const payload = new Uint8Array(20 + index).fill(0x41)
      file.addSample(trackId, payload, {
        duration: 3000,
        cts: index === 1 ? 6000 : index * 3000,
        dts: index * 3000,
        is_sync: index === 0,
      })
    }
  } else {
    for (let index = 0; index < 4; index += 1) {
      const payload = new Uint8Array(16 + index).fill(0x42)
      file.addSample(trackId, payload, {
        duration: 1024,
        cts: index * 1024,
        dts: index * 1024,
        is_sync: true,
      })
    }
  }
  return file.getBuffer()
}

function inspectOutput(bytes: Uint8Array): Promise<{ info: MP4Info; sampleCounts: Record<number, number>; boxTypes: string[] }> {
  return new Promise((resolve, reject) => {
    const file = MP4Box.createFile()
    let info: MP4Info | null = null
    let parseError: string | null = null
    file.onError = (error: string) => {
      parseError = String(error)
    }
    file.onReady = (ready) => {
      info = ready
    }
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer & { fileStart: number }
    buffer.fileStart = 0
    file.appendBuffer(buffer)
    file.flush()
    if (parseError) {
      reject(new Error(parseError))
      return
    }
    const readyInfo = info as MP4Info | null
    if (!readyInfo) {
      reject(new Error('MP4Box 未能解析输出 MP4'))
      return
    }
    const sampleCounts: Record<number, number> = {}
    for (const track of [...readyInfo.videoTracks, ...readyInfo.audioTracks]) {
      const trackObject = file.getTrackById(track.id) as { samples?: unknown[] } | null
      sampleCounts[track.id] = trackObject?.samples?.length ?? 0
    }
    resolve({
      info: readyInfo,
      sampleCounts,
      boxTypes: listTopLevelBoxTypes(bytes),
    })
  })
}

describe('MP4 无损混流', () => {
  test('输出包含合法 ftyp/moov/mdat 且保留音视频双轨与样本数', async () => {
    const videoInput = buildSyntheticTrack('video')
    const audioInput = buildSyntheticTrack('audio')
    const progress: number[] = []
    const output = await muxTracksToMp4(videoInput, audioInput, (p) => progress.push(p.ratio))
    expect(output.byteLength).toBeGreaterThan(0)
    expect(progress.length).toBeGreaterThan(0)
    expect(progress[progress.length - 1]).toBe(1)

    const topTypes = listTopLevelBoxTypes(output)
    expect(topTypes[0]).toBe('ftyp')
    expect(topTypes).toContain('moov')
    expect(topTypes).toContain('mdat')
    expect(topTypes.filter((type) => type === 'mdat')).toHaveLength(1)

    const parsed = parseBoxList(output, '输出 MP4')
    const moov = parsed.find((box) => box.type === 'moov')
    expect(moov).toBeTruthy()
    const moovChildren = parseBoxList(moov!.payload, 'moov')
    expect(moovChildren.map((box) => box.type)).toContain('mvhd')
    expect(moovChildren.filter((box) => box.type === 'trak')).toHaveLength(2)
    const ftyp = parsed.find((box) => box.type === 'ftyp')
    expect(ftyp?.raw.byteLength).toBeGreaterThanOrEqual(12)

    const inspected = await inspectOutput(output)
    expect(inspected.info.videoTracks).toHaveLength(1)
    expect(inspected.info.audioTracks).toHaveLength(1)
    expect(inspected.info.videoTracks[0]?.timescale).toBe(90000)
    expect(inspected.info.audioTracks[0]?.timescale).toBe(48000)
    expect(inspected.sampleCounts[inspected.info.videoTracks[0]!.id]).toBe(3)
    expect(inspected.sampleCounts[inspected.info.audioTracks[0]!.id]).toBe(4)
    expect(getTopLevelMoovTimescale(output)).toBe(1000)

    // 驱动时长 3×3000/90000=0.1s，音频 4×1024/48000≈0.0853s，mvhd 应取最大值 100ms。
    const mvhd = moovChildren.find((box) => box.type === 'mvhd')!
    const version = mvhd.payload[0] ?? 0
    const duration =
      version === 1
        ? Number(new DataView(mvhd.payload.buffer, mvhd.payload.byteOffset + 24, 8).getBigUint64(0))
        : new DataView(mvhd.payload.buffer, mvhd.payload.byteOffset + 16, 4).getUint32(0)
    expect(duration).toBe(100)
  })

  test('仅视频轨混流不产生音频轨', async () => {
    const videoInput = buildSyntheticTrack('video')
    const output = await muxTracksToMp4(videoInput, null)
    const topTypes = listTopLevelBoxTypes(output)
    expect(topTypes).toContain('ftyp')
    expect(topTypes).toContain('moov')
    expect(topTypes).toContain('mdat')
    const inspected = await inspectOutput(output)
    expect(inspected.info.videoTracks).toHaveLength(1)
    expect(inspected.info.audioTracks).toHaveLength(0)
  })
})
