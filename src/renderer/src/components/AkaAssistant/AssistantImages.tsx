import { useState } from 'react'
import { Link } from './navigation'
import { Loader2 } from 'lucide-react'
import { AI_ASSISTANT_IMAGE_SIZES, isAiAssistantImagePending, type AiAssistantImage } from './contract'

const FAILED = 'Chưa tạo được ảnh.'

function boxOf(image: AiAssistantImage): { width: number; height: number } {
  return image.width && image.height ? { width: image.width, height: image.height } : AI_ASSISTANT_IMAGE_SIZES[image.aspect]
}

function ImageTile({ image, mediaPath }: { image: AiAssistantImage; mediaPath: string | null }) {
  // Link ảnh không tải được (ảnh đã bị xóa, mạng chặn): hiện một câu thay cho biểu tượng ảnh vỡ của trình duyệt.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
  const box = boxOf(image)
  const ratio = { aspectRatio: `${box.width} / ${box.height}` }
  if (isAiAssistantImagePending(image.status)) {
    return <div className="assistant-image">
      <div className="assistant-image-frame is-pending" style={ratio} role="status" aria-busy="true">
        <Loader2 size={16} className="assistant-spin" aria-hidden="true" />
        <span>Đang tạo ảnh…</span>
        {image.progressNote && <small>{image.progressNote}</small>}
      </div>
    </div>
  }
  if (image.status !== 'hoàn thành' || !image.url) {
    return <div className="assistant-image">
      <div className="assistant-image-frame is-error">
        <span>{FAILED}</span>
        {image.errorMessage && image.errorMessage !== FAILED && <small>{image.errorMessage}</small>}
      </div>
    </div>
  }
  const broken = brokenUrl === image.url
  return <div className="assistant-image">
    {broken
      ? <div className="assistant-image-frame is-error"><span>Chưa tải được ảnh.</span></div>
      : <a className="assistant-image-frame is-done" style={ratio} href={image.url} target="_blank" rel="noopener noreferrer">
        <img src={image.url} alt={image.alt || 'Ảnh do Trợ lý aka tạo'} width={box.width} height={box.height} loading="lazy" decoding="async"
          onError={() => setBrokenUrl(image.url)} />
      </a>}
    <div className="assistant-image-actions">
      <a href={image.url} target="_blank" rel="noopener noreferrer">Mở ảnh</a>
      {image.inLibrary && mediaPath && <Link to={mediaPath}>Mở Thư viện media</Link>}
    </div>
  </div>
}

/**
 * Ảnh đi kèm một việc. Mỗi ô giữ chỗ đúng tỉ lệ để ảnh tới không làm nhảy bố cục; ảnh đã hủy không hiện.
 * `doneOnly`: thẻ việc đang làm chỉ hiện ảnh đã xong (ảnh còn chờ đã có nhãn "Kèm N ảnh").
 */
export function AssistantImages({ images, mediaPath, doneOnly = false }: { images: readonly AiAssistantImage[]; mediaPath: string | null; doneOnly?: boolean }) {
  const shown = images.filter(image => doneOnly ? image.status === 'hoàn thành' : image.status !== 'đã hủy')
  if (!shown.length) return null
  const notSaved = shown.some(image => image.status === 'hoàn thành' && !image.inLibrary)
  return <div className={`assistant-images${shown.length > 1 ? ' is-grid' : ''}`}>
    {shown.map(image => <ImageTile key={image.id} image={image} mediaPath={mediaPath} />)}
    {notSaved && <div className="assistant-images-note">Thư viện media đã đầy nên ảnh chưa được lưu vào thư viện.</div>}
  </div>
}
