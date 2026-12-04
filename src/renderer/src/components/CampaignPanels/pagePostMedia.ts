// Media của bài đăng fanpage bằng API (docs/FANPAGE_PLAN.md bản 3, anh chốt 04/12/2026): mỗi bài là nhiều ảnh hoặc đúng 1 video
// (Facebook không nhận ảnh cùng video). Hàm thuần để form và bài kiểm dùng chung.
import type { CampaignMediaInput } from '../../../../shared/types'
import type { PageReelsVideoMeta } from '../../../../shared/facebookPagePost'

export type PagePostMediaPlan =
  | { kind: 'ok'; list: CampaignMediaInput[]; randomOne: boolean }
  /** Thêm video vào danh sách đang có ảnh (hoặc chọn ảnh lẫn video cùng lúc): hỏi khách dùng video hay giữ ảnh. */
  | { kind: 'video_over_images'; imageCount: number; useVideo: CampaignMediaInput[]; keepImages: CampaignMediaInput[] }
  /** Thêm ảnh vào danh sách đang có video: hỏi khách dùng ảnh hay giữ video. */
  | { kind: 'images_over_video'; useImages: CampaignMediaInput[]; keepVideo: CampaignMediaInput[] }

/**
 * Danh sách media sau khi thêm, theo luật 1 video. mediaOption 'all' (gửi tất cả) với video → chỉ giữ 1 video (video mới chọn);
 * 'random' với video → giữ mọi video, mỗi bài lấy ngẫu nhiên 1 (randomOne). current / additions đã lọc trùng.
 */
export function planPagePostMediaAddition(
  current: readonly CampaignMediaInput[], additions: readonly CampaignMediaInput[], mediaOption: string,
  isVideo: (item: CampaignMediaInput) => boolean
): PagePostMediaPlan {
  const pickAll = mediaOption !== 'random'
  const curVideos = current.filter(isVideo)
  const curImages = current.filter(item => !isVideo(item))
  const newVideos = additions.filter(isVideo)
  const newImages = additions.filter(item => !isVideo(item))
  const videoList = (videos: CampaignMediaInput[]) => (pickAll ? videos.slice(0, 1) : videos)
  if (newVideos.length > 0 && (curImages.length > 0 || newImages.length > 0)) {
    return {
      kind: 'video_over_images', imageCount: curImages.length + newImages.length,
      useVideo: videoList(pickAll ? newVideos : [...curVideos, ...newVideos]),
      keepImages: [...curImages, ...newImages]
    }
  }
  if (newImages.length > 0 && curVideos.length > 0) {
    return { kind: 'images_over_video', useImages: newImages, keepVideo: [...curVideos] }
  }
  if (newVideos.length > 0) {
    return { kind: 'ok', list: videoList(pickAll ? newVideos : [...curVideos, ...newVideos]), randomOne: true }
  }
  return { kind: 'ok', list: [...current, ...additions], randomOne: false }
}

/** Đọc thời lượng / kích thước video trong trình duyệt (không tải cả tệp). Không đọc được (codec lạ, hết giờ) thì trả null. */
export function readVideoMeta(src: string, timeoutMs = 8000): Promise<PageReelsVideoMeta | null> {
  return new Promise(resolve => {
    if (!src || typeof document === 'undefined') { resolve(null); return }
    const video = document.createElement('video')
    let done = false
    const finish = (meta: PageReelsVideoMeta | null) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      video.removeAttribute('src')
      try { video.load() } catch {}
      resolve(meta)
    }
    const timer = window.setTimeout(() => finish(null), timeoutMs)
    video.preload = 'metadata'
    video.muted = true
    video.onloadedmetadata = () => finish(Number.isFinite(video.duration) && video.videoWidth > 0
      ? { durationSeconds: video.duration, width: video.videoWidth, height: video.videoHeight }
      : null)
    video.onerror = () => finish(null)
    video.src = src
  })
}
