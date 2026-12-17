import { describe, expect, test } from 'bun:test'
import {
  buildCdnCandidates,
  classifyCdn,
  withCdnFailover,
  CdnFailoverError,
} from '../src/core/media/cdn'
import {
  audioKindLabel,
  codecKindLabel,
  listAvailableVideoQualities,
  parsePlayUrlResponse,
  selectBestAudioTrack,
  selectBestVideoTrack,
  selectTracksForQuality,
} from '../src/core/media/playurl'
import { parseContentRange } from '../src/core/media/download'

const SAMPLE_PLAYURL = {
  quality: 64,
  timelength: 212393,
  accept_quality: [112, 80, 64, 32, 16],
  accept_description: ['高清 1080P+', '高清 1080P', '高清 720P', '清晰 480P', '流畅 360P'],
  support_formats: [
    {
      quality: 112,
      format: 'hdflv2',
      new_description: '1080P 高码率',
      display_desc: '1080P',
      superscript: '高码率',
      codecs: ['av01.0.08M.08', 'avc1.640032', 'hev1.1.6.L150.90'],
      can_watch_qn_reason: 0,
      limit_watch_reason: 0,
    },
    {
      quality: 80,
      format: 'flv',
      new_description: '1080P 高清',
      display_desc: '1080P',
      superscript: '',
      codecs: ['avc1.640032'],
      can_watch_qn_reason: 1,
      limit_watch_reason: 0,
    },
    {
      quality: 64,
      format: 'flv720',
      new_description: '720P 准高清',
      display_desc: '720P',
      superscript: '',
      codecs: ['avc1.640028'],
      can_watch_qn_reason: 0,
      limit_watch_reason: 2,
    },
    {
      quality: 32,
      format: 'flv480',
      new_description: '480P 标清',
      display_desc: '480P',
      superscript: '',
      codecs: ['avc1.64001F'],
      can_watch_qn_reason: 0,
      limit_watch_reason: 0,
    },
  ],
  dash: {
    video: [
      {
        id: 32,
        codecid: 12,
        codecs: 'hev1.1.6.L120.90',
        bandwidth: 218550,
        width: 852,
        height: 480,
        baseUrl: 'https://b-edge.edge.mountaintoys.cn:443/video-hevc.m4s',
        backupUrl: ['https://upos-sz-mirrorcos.bilivideo.com/video-hevc.m4s'],
      },
      {
        id: 32,
        codecid: 7,
        codecs: 'avc1.64001F',
        bandwidth: 786766,
        width: 852,
        height: 480,
        baseUrl: 'https://xy123.mcdn.bilivideo.cn:8082/video-avc.m4s',
        backupUrl: [
          'https://b-edge.edge.mountaintoys.cn:4483/video-avc.m4s',
          'https://upos-sz-mirrorhwo1.bilivideo.com/video-avc.m4s',
        ],
      },
      {
        id: 32,
        codecid: 13,
        codecs: 'av01.0.08M.08',
        bandwidth: 184371,
        width: 852,
        height: 480,
        baseUrl: 'https://xy116.mcdn.bilivideo.cn:8082/video-av1.m4s',
        backupUrl: ['https://upos-sz-mirrorcoso1.bilivideo.com/video-av1.m4s'],
      },
      {
        id: 16,
        codecid: 7,
        codecs: 'avc1.64001E',
        bandwidth: 350253,
        width: 640,
        height: 360,
        frame_rate: '30',
        baseUrl: 'https://b-edge.edge.mountaintoys.cn/video-360.m4s',
        backup_url: [],
      },
    ],
    audio: [
      {
        id: 30216,
        codecs: 'mp4a.40.5',
        bandwidth: 43962,
        baseUrl: 'https://xy1.mcdn.bilivideo.cn:8082/audio-low.m4s',
        backupUrl: ['https://upos-sz-mirrorcos.bilivideo.com/audio-low.m4s'],
      },
      {
        id: 30280,
        codecs: 'mp4a.40.2',
        bandwidth: 203786,
        baseUrl: 'https://xy2.mcdn.bilivideo.cn:8082/audio-high.m4s',
        backupUrl: ['https://upos-sz-mirrorcos.bilivideo.com/audio-high.m4s'],
      },
    ],
    dolby: { audio: [] },
  },
  durl: [],
}

describe('playurl 解析与流筛选', () => {
  test('解析清晰度、权限标识与视频编码轨', () => {
    const data = parsePlayUrlResponse(SAMPLE_PLAYURL)
    expect(data.hasDash).toBe(true)
    expect(data.quality).toBe(64)
    expect(data.qualityOptions).toHaveLength(5)
    expect(data.qualityOptions[0]?.label).toBe('1080P 高码率')
    expect(data.qualityOptions[0]?.shortLabel).toBe('1080P')
    expect(data.qualityOptions[0]?.superscript).toBe('高码率')
    expect(data.qualityOptions[1]?.disabled).toBe(true)
    expect(data.qualityOptions[1]?.disabledReason).toContain('权限')
    expect(data.qualityOptions[2]?.disabled).toBe(true)
    expect(data.qualityOptions[3]?.disabled).toBe(false)
    expect(data.videoTracks).toHaveLength(4)
    expect(data.videoTracks[0]?.codecKind).toBe('HEVC')
    expect(codecKindLabel('AVC')).toContain('H.264')
    expect(audioKindLabel('standard')).toBe('常规音轨')
    expect(audioKindLabel('flac')).toBe('Hi-Res 无损')
  })

  test('筛选最佳视频/音频轨并识别降级清晰度', () => {
    const data = parsePlayUrlResponse(SAMPLE_PLAYURL)
    const tracks = selectTracksForQuality(data, 32)
    expect(tracks?.video.codecKind).toBe('AVC')
    expect(tracks?.video.bandwidth).toBe(786766)
    expect(tracks?.video.baseUrl).toContain('mcdn')
    expect(tracks?.audio?.id).toBe(30280)
    expect(selectTracksForQuality(data, 112)).toBeNull()
    const bestHevc = selectBestVideoTrack(
      data.videoTracks.filter((track) => track.id === 32),
      'HEVC',
    )
    expect(bestHevc?.codecKind).toBe('HEVC')
    expect(selectBestAudioTrack(data.audioTracks)?.id).toBe(30280)
    expect(listAvailableVideoQualities(data)).toEqual(['480P 标清', '流畅 360P'])
  })

  test('兼容仅返回 durl 的单文件视频', () => {
    const data = parsePlayUrlResponse({
      quality: 64,
      timelength: 213000,
      accept_quality: [64],
      accept_description: ['高清 720P'],
      durl: [
        {
          order: 1,
          length: 213000,
          size: 51973319,
          url: 'https://upos-sz-mirrorcos.bilivideo.com/full.flv',
          backup_url: ['https://b-edge.edge.mountaintoys.cn/full.flv'],
        },
      ],
    })
    expect(data.hasDash).toBe(false)
    expect(data.durlTracks).toHaveLength(1)
    expect(data.durlTracks[0]?.codecKind).toBe('DIRECT')
    expect(data.durlTracks[0]?.backupUrls).toHaveLength(1)
    expect(data.qualityOptions[0]?.label).toBe('高清 720P')
  })
})

describe('CDN 线路过滤、排序与 failover', () => {
  test('默认过滤 PCDN 并按厂商排序', () => {
    const candidates = buildCdnCandidates(
      'https://xy123.mcdn.bilivideo.cn:8082/video.m4s',
      [
        'https://b-edge.edge.mountaintoys.cn:4483/video.m4s',
        'https://upos-sz-mirrorhwo1.bilivideo.com/video.m4s',
        'https://upos-sz-mirrorcos.bilivideo.com/video.m4s',
      ],
      { filterPcdn: true },
    )
    expect(candidates.every((candidate) => !candidate.isPcdn)).toBe(true)
    expect(candidates.map((candidate) => candidate.vendor)).toEqual(['cos', 'hw', 'edge'])
    expect(candidates[0]?.label).toBe('腾讯云 COS')
    expect(candidates[2]?.host).toContain('mountaintoys')

    const withPcdn = buildCdnCandidates(
      'https://xy123.mcdn.bilivideo.cn:8082/video.m4s',
      ['https://upos-sz-mirrorcos.bilivideo.com/video.m4s'],
      { filterPcdn: false },
    )
    expect(withPcdn.some((candidate) => candidate.isPcdn)).toBe(true)
    expect(withPcdn[withPcdn.length - 1]?.isPcdn).toBe(true)
    expect(classifyCdn('https://x.mcdn.bilivideo.cn/a').isPcdn).toBe(true)
  })

  test('仅 PCDN 时保留降级候选且支持优先线路', () => {
    const onlyPcdn = buildCdnCandidates(
      'https://xy123.mcdn.bilivideo.cn/video.m4s',
      [],
      { filterPcdn: true },
    )
    expect(onlyPcdn).toHaveLength(1)
    expect(onlyPcdn[0]?.isPcdn).toBe(true)

    const preferred = buildCdnCandidates(
      'https://upos-sz-mirrorcos.bilivideo.com/a.m4s',
      ['https://upos-sz-mirrorali.bilivideo.com/b.m4s'],
      { preferredUrl: 'https://upos-sz-mirrorali.bilivideo.com/b.m4s' },
    )
    expect(preferred[0]?.url).toContain('mirrorali')
  })

  test('failover 在失败/超时后切换下一线路，但中止不切换', async () => {
    const calls: string[] = []
    const result = await withCdnFailover(
      [
        { url: 'https://upos-sz-mirrorcos.bilivideo.com/1.m4s' },
        { url: 'https://upos-sz-mirrorali.bilivideo.com/2.m4s' },
      ],
      async (candidate) => {
        calls.push(candidate.url)
        if (calls.length === 1) throw new Error('请求超时')
        return 'ok'
      },
    )
    expect(result).toBe('ok')
    expect(calls).toHaveLength(2)
    expect(calls[1]).toContain('mirrorali')

    const abortCalls: string[] = []
    const abortError = new DOMException('已取消', 'AbortError')
    let caught: unknown = null
    try {
      await withCdnFailover(
        ['https://upos-sz-mirrorcos.bilivideo.com/1.m4s', 'https://upos-sz-mirrorali.bilivideo.com/2.m4s'],
        async (candidate) => {
          abortCalls.push(candidate.url)
          throw abortError
        },
      )
    } catch (error) {
      caught = error
    }
    expect(caught).toBe(abortError)
    expect(abortCalls).toHaveLength(1)

    let emptyError: unknown = null
    try {
      await withCdnFailover([], async () => 'never')
    } catch (error) {
      emptyError = error
    }
    expect(emptyError instanceof CdnFailoverError).toBe(true)
  })
})

describe('Content-Range 解析', () => {
  test('解析合法与非法分片范围', () => {
    expect(parseContentRange('bytes 0-1023/5799771')).toEqual({
      start: 0,
      end: 1023,
      total: 5799771,
    })
    expect(parseContentRange('bytes 0-0/1')).toEqual({ start: 0, end: 0, total: 1 })
    expect(parseContentRange('bytes 100-50/200')).toBeNull()
    expect(parseContentRange('bytes 0-10/10')).toBeNull()
    expect(parseContentRange('items 0-1/2')).toBeNull()
    expect(parseContentRange(null)).toBeNull()
  })
})
