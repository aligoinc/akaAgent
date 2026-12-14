import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { LoaderCircle, X } from 'lucide-react'
import {
  FIND_DATA_SOURCE_PANEL_TITLE,
  describeFindDataSourceCell,
  findDataSourceAiLabel,
  findDataSourceCellParts,
  findDataSourceContainerFieldLabel,
  findDataSourceContainerLabel,
  findDataSourceKindLabel,
  type FindDataSource,
  type FindDataSourceSummary
} from '../../../../shared/findDataSources'
import type { FindDataSourcesDetailData, FindDataSourcesIpcResult } from '../../../../shared/findDataSourcesDesktop'
import './findDataSources.css'

/** Ô "Nguồn bài": nơi đăng + đầu nội dung bài + "N nguồn khác"; bấm mở bảng "Nguồn data". */
export function FindDataSourceCell({ summary, onOpen }: { summary: FindDataSourceSummary | null | undefined; onOpen: () => void }) {
  const parts = findDataSourceCellParts(summary)
  if (!parts) return <>—</>
  return (
    <button type="button" className="find-data-source-cell" onClick={onOpen} title={describeFindDataSourceCell(summary)}>
      <span>{parts.snippet ? `${parts.head} · ${parts.snippet}` : parts.head}</span>
      {parts.others > 0 && <em>+{parts.others} nguồn khác</em>}
    </button>
  )
}

function Link({ url, label }: { url: string; label?: string }) {
  if (!url) return <>{label || '—'}</>
  return <a href={url} target="_blank" rel="noreferrer" title={url}>{label || url}</a>
}

function formatTime(value: string): string {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('vi-VN')
}

function SourceCard({ source, showCampaign }: { source: FindDataSource; showCampaign: boolean }) {
  const isPostLike = source.kind === 'post' || source.kind === 'comment'
  const ai = findDataSourceAiLabel(source)
  const fields: Array<[string, ReactNode]> = []
  if (showCampaign && source.campaignName) fields.push(['Chiến dịch', source.campaignName])
  const container = findDataSourceContainerLabel(source)
  if (container || source.containerUrl) {
    fields.push([findDataSourceContainerFieldLabel(source.kind), <Link key="c" url={source.containerUrl} label={source.containerName || undefined} />])
  }
  if (isPostLike && source.postUrl) fields.push(['Link bài', <Link key="p" url={source.postUrl} />])
  if (isPostLike && (source.authorName || source.authorUrl)) {
    fields.push([source.kind === 'comment' ? 'Người comment' : 'Người đăng', <Link key="a" url={source.authorUrl} label={source.authorName || undefined} />])
  }
  if (isPostLike && source.postContent) fields.push(['Nội dung bài', source.postContent])
  if (source.kind === 'comment' && source.commentContent) fields.push(['Comment', source.commentContent])
  if (source.searchKeyword) fields.push(['Từ khóa tìm', source.searchKeyword])
  if (isPostLike && source.keywordFilter) fields.push(['Bộ lọc từ khóa', source.keywordFilter])
  if (isPostLike && source.aiPrompt) fields.push(['Điều kiện AI', source.aiPrompt])
  if (isPostLike && ai) {
    fields.push(['AI đánh giá', <span key="ai" className={`find-data-sources-ai ${source.aiMatched ? 'is-match' : 'is-miss'}`}>{ai}</span>])
  }
  if (isPostLike && source.aiReason) fields.push(['Lý do AI', source.aiReason])
  return (
    <article className="find-data-sources-card">
      <div className="find-data-sources-card-header">
        <span className="find-data-sources-kind">{findDataSourceKindLabel(source.kind)}</span>
        <span className="find-data-sources-time">{formatTime(source.foundAt)}</span>
      </div>
      <dl className="find-data-sources-fields">
        {fields.map(([label, value]) => (
          <div key={label} style={{ display: 'contents' }}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  )
}

/** Bảng "Nguồn data": mọi bài / comment / group đã ra data này, mới nhất trước (đọc khi mở). */
export function FindDataSourcesPanel({ subtitle, showCampaign, load, onClose }: {
  subtitle: string
  showCampaign: boolean
  load: () => Promise<FindDataSourcesIpcResult<FindDataSourcesDetailData>>
  onClose: () => void
}) {
  const [state, setState] = useState<{ loading: boolean; sources: FindDataSource[]; message: string }>({ loading: true, sources: [], message: '' })
  useEffect(() => {
    let cancelled = false
    load().then(result => {
      if (cancelled) return
      if (!result.ok) setState({ loading: false, sources: [], message: result.message })
      else if (!result.data || result.data.restricted) setState({ loading: false, sources: [], message: 'Chưa có nguồn data.' })
      else setState({ loading: false, sources: result.data.sources, message: result.data.sources.length === 0 ? 'Chưa có nguồn data.' : '' })
    }).catch(() => {
      if (!cancelled) setState({ loading: false, sources: [], message: 'Không đọc được nguồn data, thử lại sau' })
    })
    return () => { cancelled = true }
  }, [load])
  // Gắn vào body: ô mở bảng nằm trong chi tiết chiến dịch, khung đó tạo lớp riêng nên thanh "Chiến dịch" che mất tiêu đề.
  return createPortal(
    <div className="find-data-sources-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
      <section className="find-data-sources-modal" role="dialog" aria-modal="true" aria-label={FIND_DATA_SOURCE_PANEL_TITLE}>
        <header>
          <div>
            <h3>{FIND_DATA_SOURCE_PANEL_TITLE}</h3>
            <p>{subtitle}{state.sources.length > 1 ? ` · ${state.sources.length} nguồn` : ''}</p>
          </div>
          <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng"><X size={17} /></button>
        </header>
        <div className="find-data-sources-list">
          {state.loading ? (
            <div className="find-data-sources-empty"><LoaderCircle size={20} className="spin" /><span>Đang tải nguồn data...</span></div>
          ) : state.message ? (
            <div className="find-data-sources-empty"><span>{state.message}</span></div>
          ) : state.sources.map(source => <SourceCard key={source.id} source={source} showCampaign={showCampaign} />)}
        </div>
        <footer>
          <button type="button" className="btn btn-primary" onClick={onClose}>Đóng</button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}
