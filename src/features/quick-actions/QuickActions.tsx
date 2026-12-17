import { useState } from 'react'
import { describeError } from '../../core/api/errors'
import type { FeatureContext } from '../../core/runtime/featureScope'
import type { VideoPageContext } from '../../core/runtime/pageContext'
import { copyText } from '../../core/utils/clipboard'
import { Icon } from '../../ui/icons'
import type { ShowToast } from '../toolbox/types'
import {
  buildTimestampedLink,
  captureCurrentFrame,
} from './actions'
import { useFullscreenComments } from './fullscreenComments'

interface QuickActionsProps {
  ctx: FeatureContext
  context: VideoPageContext | null
  listening: boolean
  onToggleListening: () => void
  onToast: ShowToast
}

type BusyAction = 'screenshot' | 'link' | null

export function QuickActions({
  ctx,
  context,
  listening,
  onToggleListening,
  onToast,
}: QuickActionsProps) {
  const [busy, setBusy] = useState<BusyAction>(null)
  const fullscreenComments = useFullscreenComments(onToast)

  const handleScreenshot = async () => {
    if (busy) return
    setBusy('screenshot')
    try {
      const filename = await captureCurrentFrame(
        ctx.bridge,
        context?.title || document.title || 'bilibili',
      )
      onToast(`已保存截图：${filename}`)
    } catch (error) {
      onToast(`截取画面失败：${describeError(error)}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  const handleCopyLink = async () => {
    if (busy) return
    setBusy('link')
    try {
      const link = await buildTimestampedLink(ctx.bridge)
      const ok = await copyText(link)
      if (ok) {
        onToast('已复制当前时间点空降链接')
      } else {
        onToast('复制失败，请检查浏览器剪贴板权限', 'error')
      }
    } catch (error) {
      onToast(`复制空降链接失败：${describeError(error)}`, 'error')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="bilix-quick-toolbar" aria-label="快捷操作">
      <div className="bilix-quick-grid">
        <button
          type="button"
          className="bilix-action"
          onClick={() => void handleScreenshot()}
          disabled={busy !== null}
          aria-label="截取当前视频画面"
          title="截取当前画面并保存为 PNG"
        >
          <Icon name="camera" />
          <span>{busy === 'screenshot' ? '截取中…' : '截取画面'}</span>
        </button>
        <button
          type="button"
          className="bilix-action"
          onClick={() => void handleCopyLink()}
          disabled={busy !== null}
          aria-label="复制当前播放时间点链接"
          title="复制带当前时间点的空降链接"
        >
          <Icon name="link" />
          <span>{busy === 'link' ? '复制中…' : '空降链接'}</span>
        </button>
        <button
          type="button"
          className={`bilix-action${listening ? ' is-active' : ''}`}
          onClick={onToggleListening}
          aria-pressed={listening}
          aria-label={listening ? '退出听视频模式' : '开启听视频模式'}
          title={listening ? '退出聆听视图' : '隐藏画面，保留音频播放'}
        >
          <Icon name="headphones" />
          <span>{listening ? '正在听' : '听视频'}</span>
        </button>
        <button
          type="button"
          className={`bilix-action${fullscreenComments.active ? ' is-active' : ''}`}
          onClick={fullscreenComments.toggle}
          aria-pressed={fullscreenComments.active}
          aria-label={
            fullscreenComments.active ? '关闭网页全屏评论区' : '显示网页全屏评论区'
          }
          title={
            fullscreenComments.active
              ? '关闭网页全屏评论区侧栏'
              : '显示网页全屏评论区（需先进入网页全屏）'
          }
        >
          <Icon name="comments" />
          <span>{fullscreenComments.active ? '关闭评论' : '全屏评论区'}</span>
        </button>
      </div>
    </section>
  )
}
