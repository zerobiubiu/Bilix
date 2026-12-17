import { describe, expect, test } from 'bun:test'
import {
  buildBatchFileBaseName,
  parseMedialistInfo,
  parseMedialistPage,
  parsePgcCollection,
  parseViewCollection,
  parseWatchLaterPage,
  renumberCollectionItems,
} from '../src/core/runtime/collection'
import { sanitizeSettings } from '../src/core/storage/settings'
import type { MediaTrack, PlayUrlData } from '../src/core/media/playurl'
import { selectBatchVideoTrack } from '../src/features/media-downloader/collectionLoader'

describe('合集/选集数据解析', () => {
  test('view 接口：识别多 P 与 UP 合集，单视频返回 null', () => {
    const multi = parseViewCollection({
      aid: 100,
      bvid: 'BV1multi',
      title: '多P视频',
      pages: [
        { cid: 1001, page: 1, part: '第一段', duration: 60 },
        { cid: 1002, page: 2, part: '第二段', duration: 75 },
      ],
    })
    expect(multi?.kind).toBe('pages')
    expect(multi?.title).toBe('多P视频')
    expect(multi?.items).toHaveLength(2)
    expect(multi?.items[1]).toEqual({
      id: 'pages:100:1002',
      kind: 'video',
      bvid: 'BV1multi',
      aid: 100,
      cid: 1002,
      title: '多P视频 P2 第二段',
      page: 2,
      pageCount: 2,
      durationSec: 75,
      order: 2,
    })

    const ugc = parseViewCollection({
      aid: 999,
      bvid: 'BV1cur',
      title: '当前视频',
      pages: [{ cid: 9001, page: 1, part: '当前视频', duration: 10 }],
      ugc_season: {
        id: 813161,
        title: '真人合集！',
        sections: [
          {
            title: '正片',
            episodes: [
              {
                id: 1,
                aid: 690803558,
                bvid: 'BV1P24y1k7XT',
                cid: 910680695,
                title: '医生一眼就看出了我的问题',
                page: { cid: 910680695, page: 1, part: '医生一眼就看出了我的问题', duration: 222 },
                pages: [
                  { cid: 910680695, page: 1, part: '医生一眼就看出了我的问题', duration: 222 },
                ],
              },
              {
                aid: 123,
                bvid: 'BV1next',
                cid: 456,
                title: '第二个视频',
                pages: [{ cid: 456, page: 1, part: '第二个视频', duration: 130 }],
              },
            ],
          },
        ],
      },
    })
    expect(ugc?.kind).toBe('ugc-season')
    expect(ugc?.title).toBe('真人合集！')
    expect(ugc?.items).toHaveLength(2)
    expect(ugc?.items[0]?.title).toBe('医生一眼就看出了我的问题')
    expect(ugc?.items[0]?.cid).toBe(910680695)
    expect(ugc?.items[1]?.order).toBe(2)
    expect(ugc?.items[1]?.durationSec).toBe(130)

    expect(
      parseViewCollection({
        aid: 1,
        bvid: 'BV1single',
        title: '单视频',
        pages: [{ cid: 2, page: 1, part: '正片', duration: 10 }],
      }),
    ).toBeNull()
  })

  test('番剧 season：解析 ep_id/cid 与毫秒时长', () => {
    const pgc = parsePgcCollection({
      code: 0,
      result: {
        season_id: 33415,
        title: '名侦探柯南（中配）',
        episodes: [
          {
            ep_id: 323085,
            aid: 540491915,
            bvid: 'BV1wi4y1b7rM',
            cid: 184593713,
            title: '1',
            long_title: '云霄飞车杀人事件',
            duration: 1494000,
          },
          {
            ep_id: 323086,
            cid: 184593714,
            title: '2',
            long_title: '董事长千金绑架事件',
            duration: 1488000,
          },
        ],
      },
    })
    expect(pgc?.kind).toBe('bangumi')
    expect(pgc?.title).toBe('名侦探柯南（中配）')
    expect(pgc?.items).toHaveLength(2)
    expect(pgc?.items[0]).toMatchObject({
      kind: 'bangumi',
      epId: '323085',
      aid: 540491915,
      cid: 184593713,
      title: '云霄飞车杀人事件',
      durationSec: 1494,
      order: 1,
    })
  })

  test('播单信息与资源列表：兼容 bv_id/pages[].id 与游标', () => {
    const info = parseMedialistInfo({
      code: 0,
      data: {
        title: '逗比的雀巢',
        media_count: 179,
        mid: 5294454,
        upper: { name: '逗比的雀巢' },
      },
    })
    expect(info).toEqual({
      title: '逗比的雀巢',
      mediaCount: 179,
      mid: 5294454,
      upperName: '逗比的雀巢',
    })

    const page = parseMedialistPage({
      code: 0,
      data: {
        has_more: true,
        total_count: 179,
        media_list: [
          {
            index: 0,
            id: 117801557757956,
            bv_id: 'BV1fcmfzYEoR',
            title: '谁给黑粉说我死了的',
            duration: 283,
            page: 1,
            pages: [
              {
                id: 44531912268,
                page: 1,
                title: '雀巢-B站A',
                duration: 283,
              },
            ],
          },
          {
            index: 1,
            id: 117682053584983,
            bv_id: 'BV11AyUz6E6h',
            title: '第二项',
            pages: [
              { id: 43940184364, page: 1, title: '第二项', duration: 100 },
              { id: 43940184365, page: 2, title: 'P2', duration: 120 },
            ],
          },
        ],
      },
    })
    expect(page.hasMore).toBe(true)
    expect(page.totalCount).toBe(179)
    expect(page.nextCursor).toBe(117682053584983)
    expect(page.items).toHaveLength(3)
    expect(page.items[0]).toMatchObject({
      kind: 'video',
      aid: 117801557757956,
      bvid: 'BV1fcmfzYEoR',
      cid: 44531912268,
      title: '谁给黑粉说我死了的',
      order: 1,
      durationSec: 283,
    })
    expect(page.items[1]?.title).toBe('第二项 P1')
    expect(page.items[2]?.title).toBe('第二项 P2 P2')
    expect(new Set(page.items.map((item) => item.order)).size).toBe(page.items.length)

    const fallback = parseMedialistPage(
      {
        data: {
          has_more: false,
          total_count: 1,
          media_list: [
            {
              id: 42,
              bv_id: 'BV1fallback',
              title: '无 index 资源',
              cid: 99,
              duration: 30,
            },
          ],
        },
      },
      20,
    )
    expect(fallback.items[0]?.order).toBe(21)
  })

  test('稍后再看：兼容普通视频与番剧条目', () => {
    const data = parseWatchLaterPage(
      {
        code: 0,
        data: {
          count: 2,
          list: [
            {
              aid: 100,
              bvid: 'BV1wl',
              cid: 200,
              title: '稍后再看视频',
              duration: 88,
              pages: [{ cid: 200, page: 1 }],
            },
            {
              aid: 300,
              cid: 400,
              title: '番剧条目',
              duration: 100,
              is_pgc: true,
              bangumi: { ep_id: 500, season: { season_id: 600 } },
            },
          ],
        },
      },
      5,
    )
    expect(data.kind).toBe('watchlater')
    expect(data.totalCount).toBe(2)
    expect(data.items[0]).toMatchObject({
      kind: 'video',
      aid: 100,
      cid: 200,
      title: '稍后再看视频',
      order: 6,
    })
    expect(data.items[1]).toMatchObject({
      kind: 'bangumi',
      epId: '500',
      cid: 400,
      order: 7,
    })
    expect(renumberCollectionItems(data.items).map((item) => item.order)).toEqual([1, 2])
  })
})

describe('合集下载命名', () => {
  test('视频标题与合集名称两种命名策略', () => {
    expect(
      buildBatchFileBaseName({
        itemTitle: '第一集：/测试?',
        collectionTitle: '我的合集',
        mode: 'video',
        selectedCount: 3,
        order: 1,
        totalCount: 12,
      }),
    ).toBe('第一集：_测试_')

    expect(
      buildBatchFileBaseName({
        itemTitle: '第一集',
        collectionTitle: '我的合集',
        mode: 'collection',
        selectedCount: 1,
        order: 7,
        totalCount: 12,
      }),
    ).toBe('我的合集')

    expect(
      buildBatchFileBaseName({
        itemTitle: '第一集',
        collectionTitle: '我的合集',
        mode: 'collection',
        selectedCount: 2,
        order: 7,
        totalCount: 12,
      }),
    ).toBe('我的合集-07')

    expect(
      buildBatchFileBaseName({
        itemTitle: '第一集',
        collectionTitle: '我的合集',
        mode: 'collection',
        selectedCount: 4,
        order: 5,
        totalCount: 179,
      }),
    ).toBe('我的合集-005')

    expect(
      buildBatchFileBaseName({
        itemTitle: '回退标题',
        collectionTitle: '  ',
        mode: 'collection',
        selectedCount: 2,
        order: 1,
        totalCount: 2,
      }),
    ).toBe('回退标题')
  })

  test('设置默认值与非法值清洗', () => {
    expect(sanitizeSettings({}).downloadNamingMode).toBe('video')
    expect(sanitizeSettings({ downloadNamingMode: 'collection' }).downloadNamingMode).toBe(
      'collection',
    )
    expect(sanitizeSettings({ downloadNamingMode: 'bad' }).downloadNamingMode).toBe('video')
  })
})

function makeTrack(
  id: number,
  bandwidth: number,
  codecKind: MediaTrack['codecKind'] = 'AVC',
): MediaTrack {
  return {
    id,
    codec: codecKind === 'HEVC' ? 'hev1.1.6.L150' : 'avc1.64001f',
    codecs: codecKind === 'HEVC' ? 'hev1.1.6.L150' : 'avc1.64001f',
    codecKind,
    bandwidth,
    width: id >= 80 ? 1920 : 1280,
    height: id >= 80 ? 1080 : 720,
    frameRate: 30,
    mimeType: 'video/mp4',
    baseUrl: `https://cdn.example.test/${id}`,
    backupUrls: [],
    segmentBase: null,
  }
}

describe('合集批量清晰度回退', () => {
  const data: PlayUrlData = {
    quality: 80,
    timelength: 1000,
    acceptQuality: [80, 64, 32],
    acceptDescription: ['1080P 高清', '720P 准高清', '480P 标清'],
    qualityOptions: [
      {
        qn: 80,
        label: '1080P 高清',
        shortLabel: '1080P',
        superscript: '',
        codecs: [],
        canWatchReason: 0,
        limitWatchReason: 0,
        disabled: false,
        disabledReason: '',
      },
      {
        qn: 64,
        label: '720P 准高清',
        shortLabel: '720P',
        superscript: '',
        codecs: [],
        canWatchReason: 0,
        limitWatchReason: 0,
        disabled: false,
        disabledReason: '',
      },
      {
        qn: 32,
        label: '480P 标清',
        shortLabel: '480P',
        superscript: '',
        codecs: [],
        canWatchReason: 0,
        limitWatchReason: 0,
        disabled: false,
        disabledReason: '',
      },
    ],
    videoTracks: [
      makeTrack(64, 2_000_000, 'HEVC'),
      makeTrack(32, 3_000_000, 'AVC'),
      makeTrack(80, 800_000, 'HEVC'),
      makeTrack(80, 900_000, 'AVC'),
    ],
    audioTracks: [],
    durlTracks: [],
    hasDash: true,
  }

  test('优先所选清晰度，缺失时按 qualityOptions 顺序回退而非按编码/带宽跨清晰度', () => {
    expect(selectBatchVideoTrack(data, 80)?.codecKind).toBe('AVC')
    expect(selectBatchVideoTrack(data, 80)?.bandwidth).toBe(900_000)
    const fallback = selectBatchVideoTrack(data, 127)
    expect(fallback?.id).toBe(80)
    expect(fallback?.codecKind).toBe('AVC')
  })

  test('缺少 qualityOptions 时回退到最高清晰度 id，再在同清晰度内选编码', () => {
    const noOptions: PlayUrlData = { ...data, qualityOptions: [] }
    const fallback = selectBatchVideoTrack(noOptions, 127)
    expect(fallback?.id).toBe(80)
    expect(fallback?.codecKind).toBe('AVC')
  })
})
