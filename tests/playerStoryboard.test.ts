import { describe, expect, test } from 'bun:test'
import {
  parsePvDataIndex,
  parseVideoShotResponse,
  resolveStoryboardFrame,
} from '../src/features/player-bar/storyboard'

describe('视频缩略图元数据解析', () => {
  test('解析并规范化协议相对图片地址', () => {
    const parsed = parseVideoShotResponse({
      code: 0,
      data: {
        img_x_len: 10,
        img_y_len: 10,
        img_x_size: 160,
        img_y_size: 90,
        image: ['//i0.hdslb.com/bfs/videoshot/137649199.jpg'],
        index: [0, 0, 5, 11],
      },
    })
    expect(parsed).toEqual({
      images: ['https://i0.hdslb.com/bfs/videoshot/137649199.jpg'],
      index: [0, 0, 5, 11],
      pvdataUrl: null,
      xLength: 10,
      yLength: 10,
      cellWidth: 160,
      cellHeight: 90,
    })
  })

  test('非法或空响应返回 null', () => {
    expect(parseVideoShotResponse(null)).toBeNull()
    expect(parseVideoShotResponse({ data: { image: [], index: [0] } })).toBeNull()
    expect(parseVideoShotResponse({ data: { image: ['//a.jpg'], index: [] } })).toBeNull()
    expect(parseVideoShotResponse({ data: { image: [1], index: [0] } })).toBeNull()
    expect(parseVideoShotResponse({ data: { image: ['//a.jpg'], index: [] } })).toBeNull()
  })

  test('index 为空但存在 pvdata 时返回可回退对象', () => {
    const parsed = parseVideoShotResponse({
      data: {
        image: ['//a.jpg'],
        index: [],
        pvdata: '//i0.hdslb.com/bfs/videoshot/a.bin',
      },
    })
    expect(parsed).toMatchObject({
      images: ['https://a.jpg'],
      index: [],
      pvdataUrl: 'https://i0.hdslb.com/bfs/videoshot/a.bin',
    })
  })

  test('pvdata 大端 uint16 时间点解析', () => {
    const bytes = new Uint8Array([0, 0, 0, 0, 0, 5, 0, 11])
    expect(parsePvDataIndex(bytes.buffer)).toEqual([0, 0, 5, 11])
  })
})

describe('缩略图帧定位', () => {
  const storyboard = {
    images: ['https://i0.hdslb.com/0.jpg', 'https://i0.hdslb.com/1.jpg'],
    index: [0, 0, 5, 11],
    pvdataUrl: null,
    xLength: 10,
    yLength: 10,
    cellWidth: 160,
    cellHeight: 90,
  }

  test('按时间分界定位单元格', () => {
    expect(resolveStoryboardFrame(storyboard, 0)).toMatchObject({
      url: storyboard.images[0],
      column: 0,
      row: 0,
    })
    expect(resolveStoryboardFrame(storyboard, 5)).toMatchObject({
      column: 1,
      row: 0,
    })
    expect(resolveStoryboardFrame(storyboard, 10.9)).toMatchObject({
      column: 1,
      row: 0,
    })
    expect(resolveStoryboardFrame(storyboard, 11)).toMatchObject({
      column: 2,
      row: 0,
    })
  })

  test('跨雪碧图切换图片并换行', () => {
    const index = Array.from({ length: 102 }, (_, i) => i * 5)
    expect(
      resolveStoryboardFrame({ ...storyboard, index }, 55),
    ).toMatchObject({
      url: storyboard.images[0],
      column: 0,
      row: 1,
    })
    const frame = resolveStoryboardFrame({ ...storyboard, index }, 506)
    expect(frame).toMatchObject({
      url: storyboard.images[1],
      column: 0,
      row: 0,
    })
  })

  test('缺少对应雪碧图时返回 null 触发时间回退', () => {
    const index = Array.from({ length: 102 }, (_, i) => i * 5)
    expect(
      resolveStoryboardFrame({ ...storyboard, index, images: [storyboard.images[0]!] }, 506),
    ).toBeNull()
  })
})
