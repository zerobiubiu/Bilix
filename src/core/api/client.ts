import { BiliApiError } from './errors'
import { nextMessageId, sendExtensionMessage } from './transport'
import {
  BILIX_NS,
  type ApiProxyResponse,
  type ApiRequestMessage,
  type BilixApiPath,
} from '../rpc/protocol'

interface BiliResponseEnvelope {
  code: number
  message?: string
  data?: unknown
}

function isEnvelope(value: unknown): value is BiliResponseEnvelope {
  if (!value || typeof value !== 'object') return false
  return 'code' in value && typeof value.code === 'number'
}

export interface PlayUrlRequestParams {
  avid: number
  cid: number
  qn: number
  fnval?: number
  fnver?: number
  fourk?: number
  otype?: string
}

export class BiliApiClient {
  async requestJson(path: BilixApiPath, params: Record<string, string | number>): Promise<unknown> {
    const stringParams: Record<string, string> = {}
    for (const [key, value] of Object.entries(params)) {
      stringParams[key] = String(value)
    }
    const message: ApiRequestMessage = {
      ns: BILIX_NS,
      target: 'background',
      type: 'api.request',
      requestId: nextMessageId(),
      path,
      params: stringParams,
    }
    const response = await sendExtensionMessage<ApiProxyResponse>(message)
    if (!response) throw new BiliApiError('后台服务无响应', { kind: 'network' })
    if (!response.ok) {
      throw new BiliApiError(response.error.message, {
        kind: response.error.kind,
        status: response.error.status,
      })
    }
    if (!isEnvelope(response.data)) {
      throw new BiliApiError('接口返回格式异常', { kind: 'invalid' })
    }
    if (response.data.code !== 0) {
      throw new BiliApiError(
        typeof response.data.message === 'string' && response.data.message
          ? response.data.message
          : `接口返回错误（code ${response.data.code}）`,
        { kind: 'api', code: response.data.code },
      )
    }
    return response.data.data ?? response.data
  }

  getVideoView(params: { bvid?: string; aid?: number }): Promise<unknown> {
    const query: Record<string, string | number> = {}
    if (params.bvid) query.bvid = params.bvid
    if (params.aid) query.aid = params.aid
    return this.requestJson('/x/web-interface/view', query)
  }

  getMedialistInfo(params: {
    bizId: number
    type?: number
    tid?: number
  }): Promise<unknown> {
    return this.requestJson('/x/v1/medialist/info', {
      type: params.type ?? 1,
      biz_id: params.bizId,
      tid: params.tid ?? 0,
    })
  }

  getMedialistResources(params: {
    bizId: number
    type?: number
    ps?: number
    oid?: number
    direction?: boolean
  }): Promise<unknown> {
    const query: Record<string, string | number> = {
      type: params.type ?? 1,
      biz_id: params.bizId,
      ps: params.ps ?? 20,
      desc: 'true',
      sort_field: 1,
      tid: 0,
      otype: 2,
      with_current: 'false',
      direction: params.direction === false ? 'false' : 'true',
    }
    if (params.oid) query.oid = params.oid
    return this.requestJson('/x/v2/medialist/resource/list', query)
  }

  getWatchLaterPage(params: { pn: number; ps: number }): Promise<unknown> {
    return this.requestJson('/x/v2/history/toview/web', {
      pn: params.pn,
      ps: params.ps,
    })
  }

  getSignedPlayerSubtitles(aid: number, cid: number): Promise<unknown> {
    return this.requestJson('/x/player/wbi/v2', { aid, cid })
  }

  getDmViewSubtitles(aid: number, cid: number): Promise<unknown> {
    return this.requestJson('/x/v2/dm/view', { aid, oid: cid, type: 1 })
  }

  getVideoShot(aid: number, cid: number): Promise<unknown> {
    return this.requestJson('/x/player/videoshot', { aid, cid, index: 1 })
  }

  getPlayUrl(params: PlayUrlRequestParams): Promise<unknown> {
    return this.requestJson('/x/player/wbi/playurl', {
      avid: params.avid,
      cid: params.cid,
      qn: params.qn,
      fnval: params.fnval ?? 4048,
      fnver: params.fnver ?? 0,
      fourk: params.fourk ?? 1,
      otype: params.otype ?? 'json',
    })
  }

  getPgcPlayUrl(params: {
    epId?: string
    cid: number
    qn: number
    fnval?: number
    fnver?: number
    fourk?: number
    otype?: string
  }): Promise<unknown> {
    const query: Record<string, string | number> = {
      cid: params.cid,
      qn: params.qn,
      fnval: params.fnval ?? 4048,
      fnver: params.fnver ?? 0,
      fourk: params.fourk ?? 1,
      otype: params.otype ?? 'json',
    }
    if (params.epId) query.ep_id = params.epId
    return this.requestJson('/pgc/player/web/v2/playurl', query)
  }

  getPgcSeason(params: { epId?: string; seasonId?: string }): Promise<unknown> {
    const query: Record<string, string | number> = {}
    if (params.epId) query.ep_id = params.epId
    if (params.seasonId) query.season_id = params.seasonId
    return this.requestJson('/pgc/view/web/season', query)
  }

  getPlayUrlDurlFallback(params: {
    avid: number
    cid: number
    qn: number
  }): Promise<unknown> {
    return this.requestJson('/x/player/playurl', {
      avid: params.avid,
      cid: params.cid,
      qn: params.qn,
      fnval: 0,
      fnver: 0,
      fourk: 0,
      otype: 'json',
    })
  }
}
