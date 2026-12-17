import { describe, expect, test } from 'bun:test'
import {
  alignAudioSlice,
  alignVideoSlice,
  parseSidxBox,
  planSlice,
} from '../src/core/media/sidx'
import { formatSliceTime, parseSliceTimeInput } from '../src/core/media/sliceTime'

interface RefSpec {
  size: number
  duration: number
  sap?: boolean
  sapType?: number
  sapDelta?: number
  type?: number
}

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

function u64(value: number): Uint8Array {
  const out = new Uint8Array(8)
  new DataView(out.buffer).setBigUint64(0, BigInt(value))
  return out
}

function ascii(value: string): Uint8Array {
  const out = new Uint8Array(4)
  for (let i = 0; i < 4; i += 1) out[i] = value.charCodeAt(i)
  return out
}

function buildSidx(options: {
  version: 0 | 1
  timescale: number
  ept: number
  firstOffset: number
  refId?: number
  refs: RefSpec[]
}): Uint8Array {
  const fullBox = new Uint8Array(4)
  fullBox[0] = options.version
  const body: Uint8Array[] = [
    fullBox,
    u32(options.refId ?? 1),
    u32(options.timescale),
  ]
  if (options.version === 0) {
    body.push(u32(options.ept), u32(options.firstOffset))
  } else {
    body.push(u64(options.ept), u64(options.firstOffset))
  }
  body.push(u16(0), u16(options.refs.length))
  for (const ref of options.refs) {
    const sap = ref.sap !== false
    const referenceType = ref.type ?? 0
    const word0 = ((referenceType & 1) << 31) | (ref.size & 0x7fffffff)
    const sapType = ref.sapType ?? 1
    const sapDelta = ref.sapDelta ?? 0
    const word2 =
      ((sap ? 1 : 0) << 31) | ((sapType & 7) << 28) | (sapDelta & 0x0fffffff)
    body.push(u32(word0), u32(ref.duration), u32(word2))
  }
  const payload = concat(body)
  return concat([u32(payload.byteLength + 8), ascii('sidx'), payload])
}

describe('sidx 解析', () => {
  test('解析 version 0：ept/timescale/字节锚点与 SAP 位域', () => {
    const box = buildSidx({
      version: 0,
      timescale: 1000,
      ept: 0,
      firstOffset: 0,
      refId: 1,
      refs: [
        { size: 1000, duration: 4000 },
        { size: 2000, duration: 4000, sap: false, sapType: 0, sapDelta: 12 },
        { size: 1500, duration: 4000 },
      ],
    })
    const info = parseSidxBox(box, 1547)
    expect(info.version).toBe(0)
    expect(info.timescale).toBe(1000)
    expect(info.anchorByte).toBe(1548)
    expect(info.references).toHaveLength(3)
    expect(info.references[0]).toMatchObject({
      startTime: 0,
      endTime: 4,
      startByte: 1548,
      endByte: 2547,
      startsWithSap: true,
      sapType: 1,
      sapDeltaTime: 0,
    })
    expect(info.references[1]).toMatchObject({
      startTime: 4,
      endTime: 8,
      startByte: 2548,
      endByte: 4547,
      startsWithSap: false,
      sapDeltaTime: 12,
    })
    expect(info.references[2]).toMatchObject({
      startByte: 4548,
      endByte: 6047,
      endTime: 12,
    })
  })

  test('解析 version 1：支持 64 位 ept/first_offset 与 first_offset 锚点', () => {
    const box = buildSidx({
      version: 1,
      timescale: 1000,
      ept: 5000,
      firstOffset: 128,
      refs: [
        { size: 300, duration: 2000 },
        { size: 400, duration: 2000 },
      ],
    })
    const info = parseSidxBox(box, 99)
    expect(info.version).toBe(1)
    expect(info.earliestPresentationTime).toBe(5000)
    expect(info.firstOffset).toBe(128)
    expect(info.anchorByte).toBe(228)
    expect(info.references[0]?.startTime).toBe(5)
    expect(info.references[0]?.startByte).toBe(228)
    expect(info.references[1]?.endByte).toBe(927)
    expect(info.references[1]?.endTime).toBe(9)
  })

  test('跳过前置 ssix 盒并在缺少 sidx 时抛错', () => {
    const box = buildSidx({
      version: 0,
      timescale: 1000,
      ept: 0,
      firstOffset: 0,
      refs: [{ size: 100, duration: 1000 }],
    })
    const ssixPayload = new Uint8Array(8)
    const ssix = concat([u32(16), ascii('ssix'), ssixPayload])
    const info = parseSidxBox(concat([ssix, box]), 10)
    expect(info.referenceCount).toBe(1)
    expect(() => parseSidxBox(ssix, 10)).toThrow(/sidx/)
  })
})

describe('切片关键帧对齐与音视频区间覆盖', () => {
  const video = parseSidxBox(
    buildSidx({
      version: 0,
      timescale: 1000,
      ept: 0,
      firstOffset: 0,
      refs: [
        { size: 100, duration: 4000 },
        { size: 200, duration: 4000 },
        { size: 300, duration: 4000 },
        { size: 400, duration: 4000 },
      ],
    }),
    99,
  )
  const audio = parseSidxBox(
    buildSidx({
      version: 0,
      timescale: 48000,
      ept: 0,
      firstOffset: 0,
      refs: [
        { size: 50, duration: 192000 },
        { size: 60, duration: 192000 },
        { size: 70, duration: 192000 },
        { size: 80, duration: 192000 },
      ],
    }),
    49,
  )

  test('视频起点向后对齐关键帧分片，终点截断到请求时间', () => {
    const alignment = alignVideoSlice(video, 4.2, 11)
    expect(alignment.firstRefIndex).toBe(1)
    expect(alignment.lastRefIndex).toBe(2)
    expect(alignment.startTime).toBe(4)
    expect(alignment.endTime).toBe(11)
    expect(alignment.coveredEndTime).toBe(12)
    expect(alignment.startByte).toBe(200)
    expect(alignment.endByte).toBe(99 + 1 + 100 + 200 + 300 - 1)
    expect(alignment.totalBytes).toBe(200 + 300)
  })

  test('跳过非 SAP 分片并向前寻找最近关键帧', () => {
    const gapped = parseSidxBox(
      buildSidx({
        version: 0,
        timescale: 1000,
        ept: 0,
        firstOffset: 0,
        refs: [
          { size: 100, duration: 4000, sap: true },
          { size: 100, duration: 4000, sap: false },
          { size: 100, duration: 4000, sap: true },
        ],
      }),
      99,
    )
    const alignment = alignVideoSlice(gapped, 5, 9)
    expect(alignment.firstRefIndex).toBe(0)
    expect(alignment.lastRefIndex).toBe(2)
    expect(alignment.endTime).toBe(9)
  })

  test('B 站 sidx 0.021s 偏移在小容差下不再多选整个 5 秒分片', () => {
    const biliVideo = parseSidxBox(
      buildSidx({
        version: 0,
        timescale: 16000,
        ept: 336,
        firstOffset: 0,
        refs: [
          { size: 1000, duration: 80000 },
          { size: 2000, duration: 80000 },
          { size: 3000, duration: 80000 },
        ],
      }),
      1547,
    )
    const strict = alignVideoSlice(biliVideo, 5, 10)
    expect(strict.firstRefIndex).toBe(0)
    expect(strict.lastRefIndex).toBe(1)
    const tolerant = alignVideoSlice(biliVideo, 5, 10, { sapToleranceSec: 0.25 })
    expect(tolerant.firstRefIndex).toBe(1)
    expect(tolerant.lastRefIndex).toBe(1)
    expect(tolerant.startTime).toBeCloseTo(5.021, 3)
    expect(tolerant.endTime).toBe(10)
    expect(tolerant.totalBytes).toBe(2000)
  })

  test('planSlice 对齐音频覆盖范围并计算拉取字节数', () => {
    const plan = planSlice(video, audio, 5, 9)
    expect(plan.windowStart).toBe(4)
    expect(plan.windowEnd).toBe(9)
    expect(plan.duration).toBe(5)
    expect(plan.audio?.firstRefIndex).toBe(1)
    expect(plan.audio?.lastRefIndex).toBe(2)
    expect(plan.audio?.startByte).toBe(49 + 1 + 50)
    expect(plan.audio?.endByte).toBe(49 + 1 + 50 + 60 + 70 - 1)
    expect(alignAudioSlice(audio, 4, 8).firstRefIndex).toBe(1)
  })

  test('非法时间、无关键帧与无覆盖音频明确抛错', () => {
    expect(() => alignVideoSlice(video, 5, 5)).toThrow()
    expect(() => alignVideoSlice(video, -1, 5)).toThrow()
    expect(() => alignVideoSlice(video, 17, 20)).toThrow()
    const noSap = parseSidxBox(
      buildSidx({
        version: 0,
        timescale: 1000,
        ept: 0,
        firstOffset: 0,
        refs: [{ size: 10, duration: 1000, sap: false }],
      }),
      10,
    )
    expect(() => alignVideoSlice(noSap, 0, 0.5)).toThrow(/关键帧/)
    expect(() => alignAudioSlice(audio, 100, 110)).toThrow(/覆盖/)
  })
})

describe('切片时间输入解析', () => {
  test('支持 mm:ss、hh:mm:ss、纯秒数与小数秒', () => {
    expect(parseSliceTimeInput('05')).toBe(5)
    expect(parseSliceTimeInput('5.5')).toBe(5.5)
    expect(parseSliceTimeInput('00:10')).toBe(10)
    expect(parseSliceTimeInput('01:02:03')).toBe(3723)
    expect(parseSliceTimeInput('  12:34  ')).toBe(754)
    expect(parseSliceTimeInput('')).toBeNull()
    expect(parseSliceTimeInput('1:60')).toBeNull()
    expect(parseSliceTimeInput('abc')).toBeNull()
    expect(formatSliceTime(65)).toBe('01:05')
    expect(formatSliceTime(3723)).toBe('01:02:03')
  })
})
