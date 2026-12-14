import { Play } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { messageTextParts, youtubePreviewLinks, type YoutubeLink } from './messageLinks'

type YoutubeVideo = Extract<YoutubeLink, { kind: 'video' }>

/**
 * Chữ của một câu trả lời của Trợ lý aka: link bấm được (mở tab mới), các phần khác giữ nguyên văn. Dưới chữ là thẻ của tối đa 2 video
 * YouTube có trong câu trả lời (docs/AKA_ASSISTANT_VIDEO_HUONG_DAN_PLAN.md): ảnh bìa, bấm thì phát ngay trong thẻ. `messageLinks.ts`
 * là bản chép nguyên văn của app iOS (apps/mobile/src/features/messageLinks.ts; bài kiểm so hai tệp), nên hai nơi nhận ra cùng link.
 */
export function AssistantLinkedText({ text, className = 'assistant-answer-text' }: { text: string; className?: string }) {
  const parts = useMemo(() => messageTextParts(text), [text])
  // Thẻ chỉ dành cho video (kênh và danh sách phát vẫn là link bấm được trong chữ), tối đa 2 thẻ như app iOS.
  const videos = useMemo(() => youtubePreviewLinks(text, 8).filter((link): link is YoutubeVideo => link.kind === 'video').slice(0, 2), [text])
  return <>
    <div className={className}>
      {parts.map((part, index) => part.kind === 'url'
        ? <a key={index} className="assistant-link" href={part.value} target="_blank" rel="noopener noreferrer">{part.text}</a>
        : <Fragment key={index}>{part.text}</Fragment>)}
    </div>
    {videos.length > 0 && <div className="assistant-videos">
      {videos.map(video => <AssistantVideoCard key={video.id} video={video} />)}
    </div>}
  </>
}

export function AssistantVideoCard({ video }: { video: YoutubeVideo }) {
  const [playing, setPlaying] = useState(false)
  const start = video.start > 0 ? `&start=${video.start}` : ''
  return <div className="assistant-video">
    {playing
      ? <iframe className="assistant-video-frame" src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0${start}`} title="Video hướng dẫn"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin" />
      : <button type="button" className="assistant-video-cover" onClick={() => setPlaying(true)} aria-label="Phát video hướng dẫn">
          <img src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`} alt="" loading="lazy" />
          <span className="assistant-video-play" aria-hidden="true"><Play size={22} fill="currentColor" /></span>
        </button>}
    <a className="assistant-video-open" href={video.href} target="_blank" rel="noopener noreferrer">Mở trên YouTube</a>
  </div>
}
