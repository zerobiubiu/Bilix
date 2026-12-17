import { describe, expect, test } from 'bun:test'
import { capabilityNotice, computeCapabilities } from '../src/core/capabilities'
import {
  buildAria2cCommand,
  buildCurlCommand,
} from '../src/core/media/downloadCommands'
import {
  parsePgcPlayUrlResponse,
  parsePlayUrlResponse,
} from '../src/core/media/playurl'
import { parseBilibiliRoute } from '../src/core/runtime/routeWatcher'
import {
  parsePgcSeasonResponse,
} from '../src/core/runtime/pageContext'

describe('多页面路由解析', () => {
  test('普通视频、番剧、合集与稍后再看页面类型与身份键', () => {
    const video = parseBilibiliRoute('https://www.bilibili.com/video/BV1fcmfzYEoR?p=2')!
    expect(video.pageKind).toBe('video')
    expect(video.bvid).toBe('BV1fcmfzYEoR')
    expect(video.page).toBe(2)
    expect(video.isPlayerRoute).toBe(true)

    const ep1 = parseBilibiliRoute('https://www.bilibili.com/bangumi/play/ep323085')!
    const ep2 = parseBilibiliRoute('https://www.bilibili.com/bangumi/play/ep323086?from_spmid=666.25')!
    expect(ep1.pageKind).toBe('bangumi')
    expect(ep1.ep).toBe('323085')
    expect(ep1.identityKey).not.toBe(ep2.identityKey)
    const ss = parseBilibiliRoute('https://www.bilibili.com/bangumi/play/ss33415')!
    expect(ss.pageKind).toBe('bangumi')
    expect(ss.ss).toBe('33415')
    expect(ss.isPlayerRoute).toBe(true)

    const playlist = parseBilibiliRoute(
      'https://www.bilibili.com/list/5294454?bvid=BV1fcmfzYEoR&oid=117801557757956',
    )!
    expect(playlist.pageKind).toBe('playlist')
    expect(playlist.bvid).toBe('BV1fcmfzYEoR')
    expect(playlist.oid).toBe(117801557757956)
    expect(playlist.isPlayerRoute).toBe(true)
    const playlistNext = parseBilibiliRoute(
      'https://www.bilibili.com/list/5294454?bvid=BV1xx411c7mD&oid=117801557757957',
    )!
    expect(playlist.identityKey).not.toBe(playlistNext.identityKey)

    const watchlater = parseBilibiliRoute(
      'https://www.bilibili.com/list/watchlater?bvid=BV1xx411c7mD&aid=123',
    )!
    expect(watchlater.pageKind).toBe('watchlater')
    expect(watchlater.bvid).toBe('BV1xx411c7mD')
    expect(watchlater.aid).toBe(123)
    expect(watchlater.isPlayerRoute).toBe(true)
  })
})

describe('playurl SegmentBase 与番剧 PGC 解析', () => {
  const baseDashTrack = {
    id: 32,
    codecid: 7,
    codecs: 'avc1.64001F',
    bandwidth: 800000,
    width: 852,
    height: 480,
    baseUrl: 'https://upos-sz-mirrorcos.bilivideo.com/v.m4s',
    backupUrl: ['https://b-edge.edge.mountaintoys.cn:4483/v.m4s'],
  }

  test('解析 SegmentBase 大小写字段并容忍缺失/非法值', () => {
    const parsed = parsePlayUrlResponse({
      quality: 32,
      accept_quality: [32],
      accept_description: ['480P'],
      dash: {
        video: [
          {
            ...baseDashTrack,
            SegmentBase: { Initialization: '0-1011', indexRange: '1012-1547' },
          },
          {
            ...baseDashTrack,
            id: 16,
            segment_base: { initialization: '0-99', index_range: '100-150' },
          },
          {
            ...baseDashTrack,
            id: 8,
            SegmentBase: { Initialization: 'bad', indexRange: '100-50' },
          },
        ],
        audio: [],
      },
    })
    expect(parsed.videoTracks[0]?.segmentBase).toEqual({
      initialization: '0-1011',
      indexRange: '1012-1547',
    })
    expect(parsed.videoTracks[1]?.segmentBase).toEqual({
      initialization: '0-99',
      indexRange: '100-150',
    })
    expect(parsed.videoTracks[2]?.segmentBase).toBeNull()
    expect(parsed.durlTracks).toHaveLength(0)
  })

  test('番剧 pgc playurl：解包 result.video_info、识别试看/登录/大会员与权限禁用', () => {
    const raw = {
      code: 0,
      result: {
        play_check: { play_detail: 'PLAY_WHOLE' },
        play_view_business_info: {
          user_status: { is_login: 0 },
          vip_info: { real_vip: false },
        },
        video_info: {
          is_preview: false,
          quality: 32,
          timelength: 1494000,
          accept_quality: [80, 64, 32],
          accept_description: ['1080P 高清', '720P 准高清', '480P 标清'],
          support_formats: [
            {
              quality: 80,
              new_description: '1080P 高清',
              display_desc: '1080P',
              need_login: true,
              can_watch_qn_reason: 0,
              limit_watch_reason: 0,
            },
            {
              quality: 64,
              new_description: '720P 准高清',
              display_desc: '720P',
              need_login: true,
              can_watch_qn_reason: 0,
              limit_watch_reason: 0,
            },
            {
              quality: 32,
              new_description: '480P 标清',
              display_desc: '480P',
              need_login: false,
              can_watch_qn_reason: 0,
              limit_watch_reason: 0,
            },
          ],
          dash: {
            video: [
              {
                ...baseDashTrack,
                SegmentBase: { Initialization: '0-1011', indexRange: '1012-1547' },
              },
            ],
            audio: [
              {
                id: 30216,
                codecs: 'mp4a.40.5',
                bandwidth: 44000,
                baseUrl: 'https://upos-sz-mirrorcos.bilivideo.com/a.m4s',
                SegmentBase: { Initialization: '0-953', indexRange: '954-4573' },
              },
            ],
          },
        },
      },
    }
    const parsed = parsePgcPlayUrlResponse(raw)
    expect(parsed.hasDash).toBe(true)
    expect(parsed.videoTracks).toHaveLength(1)
    expect(parsed.audioTracks).toHaveLength(1)
    expect(parsed.videoTracks[0]?.segmentBase?.indexRange).toBe('1012-1547')
    expect(parsed.audioTracks[0]?.segmentBase?.initialization).toBe('0-953')
    expect(parsed.pgc).toEqual({
      isPreview: false,
      playCheck: 'PLAY_WHOLE',
      loggedIn: false,
      vip: false,
    })
    const byQn = new Map(parsed.qualityOptions.map((option) => [option.qn, option]))
    expect(byQn.get(80)?.disabled).toBe(true)
    expect(byQn.get(80)?.disabledReason).toContain('登录')
    expect(byQn.get(64)?.disabled).toBe(true)
    expect(byQn.get(32)?.disabled).toBe(false)
  })

  test('番剧 pgc playurl：试看片段与 durls 兜底', () => {
    const parsed = parsePgcPlayUrlResponse({
      result: {
        play_check: 'PLAY_PREVIEW',
        video_info: {
          is_preview: true,
          quality: 32,
          accept_quality: [32],
          accept_description: ['480P 标清'],
          durls: [
            {
              order: 1,
              url: 'https://upos-sz-mirrorcos.bilivideo.com/preview.mp4',
              backup_url: ['https://b-edge.edge.mountaintoys.cn:4483/preview.mp4'],
            },
          ],
        },
      },
    })
    expect(parsed.hasDash).toBe(false)
    expect(parsed.durlTracks).toHaveLength(1)
    expect(parsed.durlTracks[0]?.segmentBase).toBeNull()
    expect(parsed.pgc?.isPreview).toBe(true)
    expect(parsed.pgc?.playCheck).toBe('PLAY_PREVIEW')
  })

  test('番剧 season 元数据解析并转换毫秒时长', () => {
    const season = parsePgcSeasonResponse({
      code: 0,
      result: {
        season_id: 33415,
        title: '名侦探柯南(中配)',
        cover: 'https://i0.hdslb.com/bfs/bangumi/cover.jpg@100w.jpg',
        episodes: [
          {
            ep_id: 323085,
            aid: 540491915,
            bvid: 'BV1test',
            cid: 184593713,
            title: '云霄飞车杀人事件',
            long_title: '云霄飞车杀人事件',
            duration: 1494000,
          },
          {
            ep_id: 323086,
            aid: 251807980,
            cid: 184593767,
            title: '董事长千金绑架事件',
            duration: 1494000,
          },
        ],
      },
    })!
    expect(season.seasonId).toBe(33415)
    expect(season.title).toBe('名侦探柯南(中配)')
    expect(season.cover).toContain('hdslb.com')
    expect(season.episodes).toHaveLength(2)
    expect(season.episodes[0]?.title).toBe('云霄飞车杀人事件')
    expect(season.episodes[0]?.durationSec).toBe(1494)
    expect(season.episodes[1]?.cid).toBe(184593767)
  })
})

describe('能力探测与命令回退', () => {
  test('Firefox 无 FSA/offscreen 时显式降级，Chromium 完整探测', () => {
    const firefox = computeCapabilities({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
      hasShowSaveFilePicker: false,
      hasOffscreen: false,
      hasDnr: false,
      hasDownloads: true,
    })
    expect(firefox.browser).toBe('firefox')
    expect(firefox.hasFileSystemAccess).toBe(false)
    expect(firefox.hasOffscreenDocument).toBe(false)
    expect(firefox.hasDnrSessionRules).toBe(false)
    expect(firefox.hasDownloadsApi).toBe(true)
    expect(capabilityNotice(firefox)).toContain('Firefox')

    const chromium = computeCapabilities({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
      hasShowSaveFilePicker: true,
      hasOffscreen: true,
      hasDnr: true,
      hasDownloads: true,
    })
    expect(chromium.browser).toBe('chromium')
    expect(chromium.hasFileSystemAccess).toBe(true)
    expect(chromium.hasOffscreenDocument).toBe(true)
    expect(capabilityNotice(chromium)).toBeNull()
  })

  test('curl / aria2c 命令携带 Referer、UA 与安全引号', () => {
    const url = 'https://upos-sz-mirrorcos.bilivideo.com/video.m4s?deadline=1&sign=a'
    const filename = '测试 视频.mp4'
    const curl = buildCurlCommand({ url, filename })
    expect(curl).toContain('curl -L')
    expect(curl).toContain('Referer: https://www.bilibili.com/')
    expect(curl).toContain('User-Agent: Mozilla/5.0')
    expect(curl).toContain(`-o "${filename}"`)
    expect(curl).toContain(`"${url}"`)
    const quoted = buildCurlCommand({ url, filename: 'a"b.mp4' })
    expect(quoted).toContain('a_b.mp4')
    expect(quoted).not.toContain('a"b.mp4"')

    const aria = buildAria2cCommand({ url, filename })
    expect(aria).toContain('aria2c')
    expect(aria).toContain('--header="Referer: https://www.bilibili.com/"')
    expect(aria).toContain('--header="User-Agent: Mozilla/5.0')
    expect(aria).toContain(`-o "${filename}"`)
    expect(aria).toContain(`"${url}"`)
  })
})
