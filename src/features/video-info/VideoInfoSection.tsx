import { useEffect, useState } from 'react'
import { describeError } from '../../core/api/errors'
import { detectCapabilities } from '../../core/capabilities'
import { copyText } from '../../core/utils/clipboard'
import { Icon } from '../../ui/icons'
import { downloadCoverImage } from '../quick-actions/actions'
import type { ShowToast, ToolboxContextState } from '../toolbox/types'

interface VideoInfoSectionProps {
  contextState: ToolboxContextState
  onToast: ShowToast
}

export function VideoInfoSection({ contextState, onToast }: VideoInfoSectionProps) {
  const [coverFailed, setCoverFailed] = useState(false)
  const [downloadingCover, setDownloadingCover] = useState(false)
  const capabilities = detectCapabilities()

  const context = contextState.status === 'ready' ? contextState.context : null
  const cover = context?.cover ?? null
  const canDownloadCover =
    Boolean(context?.cover) && capabilities.hasOffscreenDocument

  useEffect(() => {
    setCoverFailed(false)
  }, [cover])

  const handleCopy = async (label: string, value: string) => {
    const ok = await copyText(value)
    if (ok) onToast(`已复制 ${label}：${value}`)
    else onToast(`复制 ${label} 失败，请检查剪贴板权限`, 'error')
  }

  const handleDownloadCover = async () => {
    if (!context || !context.cover || downloadingCover) return
    if (!capabilities.hasOffscreenDocument) {
      onToast('当前浏览器不支持 offscreen 下载组件（Firefox 降级），高清封面下载不可用', 'error')
      return
    }
    setDownloadingCover(true)
    try {
      await downloadCoverImage(context.cover, context.title)
      onToast('高清封面下载已开始')
    } catch (error) {
      onToast(`封面下载失败：${describeError(error)}`, 'error')
    } finally {
      setDownloadingCover(false)
    }
  }

  return (
    <section className="bilix-media-summary" aria-label="视频信息">
      {contextState.status === 'loading' ? (
        <div
          className="bilix-info-skeleton"
          role="status"
          aria-label="正在获取视频信息"
          aria-busy="true"
        >
          <div className="bilix-skeleton-cover" />
          <div className="bilix-skeleton-lines" aria-hidden="true">
            <span className="bilix-skeleton-line is-wide" />
            <span className="bilix-skeleton-line" />
            <span className="bilix-skeleton-line is-short" />
          </div>
        </div>
      ) : contextState.status === 'error' ? (
        <div className="bilix-error-box" role="alert">
          <div className="bilix-error-text">{contextState.message}</div>
        </div>
      ) : context ? (
        <div className="bilix-video-info">
          <div className="bilix-cover-col">
            <div className="bilix-cover">
              {context.cover && !coverFailed ? (
                <img
                  src={context.cover}
                  alt="视频封面"
                  referrerPolicy="no-referrer"
                  onError={() => setCoverFailed(true)}
                />
              ) : (
                <Icon name="image" size={20} />
              )}
            </div>
            <button
              type="button"
              className="bilix-cover-download"
              onClick={() => void handleDownloadCover()}
              disabled={!canDownloadCover || downloadingCover}
              title={
                !capabilities.hasOffscreenDocument
                  ? '当前浏览器不支持 offscreen 下载组件（Firefox 降级）'
                  : context.cover
                    ? '下载去除压缩后缀的高清封面'
                    : '当前视频没有可用封面'
              }
              aria-label="高清封面下载"
            >
              <Icon name="download" size={12} />
              <span>{downloadingCover ? '准备中…' : '下载封面'}</span>
            </button>
          </div>
          <div className="bilix-info-main">
            <div className="bilix-video-title" title={context.title}>
              {context.title}
            </div>
            <div className="bilix-chip-row">
              {context.bvid ? (
                <button
                  type="button"
                  className="bilix-chip"
                  onClick={() => void handleCopy('bvid', context.bvid)}
                  title={`点击复制 bvid：${context.bvid}`}
                  aria-label={`复制 bvid ${context.bvid}`}
                >
                  <Icon name="copy" size={10} />
                  <span>{context.bvid}</span>
                </button>
              ) : null}
              {context.epId ? (
                <button
                  type="button"
                  className="bilix-chip"
                  onClick={() => void handleCopy('ep_id', context.epId!)}
                  title={`点击复制 ep_id：${context.epId}`}
                  aria-label={`复制 ep_id ${context.epId}`}
                >
                  <Icon name="copy" size={10} />
                  <span>{`ep${context.epId}`}</span>
                </button>
              ) : null}
              <button
                type="button"
                className="bilix-chip"
                onClick={() => void handleCopy('aid', String(context.aid))}
                title={`点击复制 aid：${context.aid}`}
                aria-label={`复制 aid ${context.aid}`}
              >
                <Icon name="copy" size={10} />
                <span>{`av${context.aid}`}</span>
              </button>
              <button
                type="button"
                className="bilix-chip"
                onClick={() => void handleCopy('cid', String(context.cid))}
                title={`点击复制 cid：${context.cid}`}
                aria-label={`复制 cid ${context.cid}`}
              >
                <Icon name="copy" size={10} />
                <span>{`cid ${context.cid}`}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
