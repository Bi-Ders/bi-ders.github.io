import type { DocumentFormat } from '../../types'

/** Bir dosyayı boyut kontrolüyle Data URL olarak okur (Demo Modu) */
export function readFileAsDataUrl(file: File, maxBytes = 1_500_000): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > maxBytes) {
      const mb = (maxBytes / (1024 * 1024)).toFixed(1)
      reject(
        new Error(
          `Dosya boyutu Demo Modu sınırını (${mb} MB) aşıyor. Daha küçük bir dosya seçin veya harici dosya linki (URL) girin.`,
        ),
      )
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Dosya okunamadı.'))
    }
    reader.onerror = () => reject(new Error('Dosya okunurken bir hata oluştu.'))
    reader.readAsDataURL(file)
  })
}

function renderImageToCanvas(file: File, maxW: number, maxH: number): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Lütfen geçerli bir görsel dosyası (PNG, JPG, WebP) seçin.'))
      return
    }
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Görsel okunamadı.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Görsel işlenemedi.'))
      img.onload = () => {
        const scale = Math.min(maxW / img.width, maxH / img.height, 1)
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Tarayıcı görsel sıkıştırmayı desteklemiyor.'))
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas)
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

/**
 * Yüklenen görseli canvas ile en fazla 1200px boyutuna küçültüp WebP File nesnesine
 * sıkıştırır (Cloudflare R2 yüklemeleri ve Demo Modu öncesi standart optimizasyon).
 */
export async function compressImageToWebPFile(
  file: File,
  maxDimension = 1200,
  quality = 0.84,
): Promise<File> {
  const canvas = await renderImageToCanvas(file, maxDimension, maxDimension)
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'gorsel'

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (webpBlob) => {
        if (webpBlob && webpBlob.type === 'image/webp') {
          resolve(webpBlob)
          return
        }
        canvas.toBlob(
          (jpgBlob) => {
            if (jpgBlob) resolve(jpgBlob)
            else reject(new Error('Görsel sıkıştırılamadı.'))
          },
          'image/jpeg',
          quality,
        )
      },
      'image/webp',
      quality,
    )
  })

  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg'
  return new File([blob], `${baseName}.${ext}`, {
    type: blob.type || 'image/webp',
    lastModified: Date.now(),
  })
}

/**
 * Yüklenen görseli canvas ile en fazla 1200px WebP olarak sıkıştırıp
 * Demo Modu (localStorage) için Data URL'ye dönüştürür.
 */
export async function compressImageToDataUrl(file: File, maxW = 1200, maxH = 1200): Promise<string> {
  const canvas = await renderImageToCanvas(file, maxW, maxH)
  const webp = canvas.toDataURL('image/webp', 0.84)
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.84)
}

const MAX_AVATAR_UPLOAD_BYTES = 1 * 1024 * 1024 // 1 MB (Worker üst sınırı)
const TARGET_AVATAR_MAX_BYTES = 980 * 1024 // Multipart başlık payı için güvenli hedef (~980 KB)
const MAX_RAW_AVATAR_INPUT_BYTES = 50 * 1024 * 1024 // 50 MB ham kamera fotoğrafı üst sınırı
const RASTER_AVATAR_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif', 'avif', 'bmp', 'gif'])

export type AvatarOutputMime = 'image/webp' | 'image/jpeg'

function validateAvatarInputFile(file: File): void {
  if (!file || file.size === 0) {
    throw new Error('Seçilen görsel dosyası boş. Lütfen geçerli bir fotoğraf seçin.')
  }
  if (file.size > MAX_RAW_AVATAR_INPUT_BYTES) {
    throw new Error('Seçilen görsel çok büyük (en fazla 50 MB). Lütfen daha küçük bir fotoğraf seçin.')
  }
  const mime = file.type.toLowerCase().trim()
  const dotIdx = file.name.lastIndexOf('.')
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx + 1).toLowerCase() : ''

  if (mime === 'image/svg+xml' || ext === 'svg') {
    throw new Error('SVG dosyaları profil fotoğrafı olarak kullanılamaz. Lütfen PNG, JPG veya WebP seçin.')
  }
  if (mime && !mime.startsWith('image/') && !RASTER_AVATAR_EXTS.has(ext)) {
    throw new Error('Lütfen geçerli bir görsel dosyası (PNG, JPG veya WebP) seçin.')
  }
  if (!mime && !RASTER_AVATAR_EXTS.has(ext)) {
    throw new Error('Lütfen geçerli bir görsel dosyası (PNG, JPG veya WebP) seçin.')
  }
}

function drawCenterSquareToCanvas(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  targetSize: number,
  forceExactSize: boolean,
): HTMLCanvasElement {
  if (srcW < 1 || srcH < 1) {
    throw new Error('Geçersiz görsel boyutu.')
  }
  const cropSide = Math.min(srcW, srcH)
  const sx = Math.floor((srcW - cropSide) / 2)
  const sy = Math.floor((srcH - cropSide) / 2)
  const outSide = forceExactSize ? targetSize : Math.max(1, Math.min(targetSize, cropSide))

  const canvas = document.createElement('canvas')
  canvas.width = outSide
  canvas.height = outSide
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Tarayıcı görsel sıkıştırmayı desteklemiyor.')
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, sx, sy, cropSide, cropSide, 0, 0, outSide, outSide)
  return canvas
}

function loadImageElementFromDataUrl(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Görsel dosyası okunamadı. Lütfen farklı bir fotoğraf deneyin.'))
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !reader.result.startsWith('data:')) {
        reject(new Error('Görsel verisi okunamadı.'))
        return
      }
      const img = new Image()
      img.onerror = () => reject(new Error('Görsel işlenemedi. Lütfen PNG, JPG veya WebP formatında bir fotoğraf seçin.'))
      img.onload = () => resolve(img)
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

async function renderSquareAvatarCanvas(file: File, maxSize: number): Promise<HTMLCanvasElement> {
  validateAvatarInputFile(file)
  const forceExactSize = file.size > MAX_AVATAR_UPLOAD_BYTES

  // 1. Öncelik: createImageBitmap — blob:/data: URL üretmez, CSP img-src kısıtlarından etkilenmez ve EXIF yönünü korur.
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      try {
        return drawCenterSquareToCanvas(bitmap, bitmap.width, bitmap.height, maxSize, forceExactSize)
      } finally {
        bitmap.close()
      }
    } catch {
      // Tarayıcı createImageBitmap ile bu formatı çözemediyse FileReader + Image yedeğine geç
    }
  }

  // 2. Yedek: FileReader Data URL + HTMLImageElement (blob: URL kullanmaz)
  const img = await loadImageElementFromDataUrl(file)
  return drawCenterSquareToCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height, maxSize, forceExactSize)
}

function createOpaqueWhiteCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const flat = document.createElement('canvas')
  flat.width = source.width
  flat.height = source.height
  const ctx = flat.getContext('2d')
  if (!ctx) return source
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, flat.width, flat.height)
  ctx.drawImage(source, 0, 0)
  return flat
}

function canvasToBlobRaw(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), mime, quality)
    } catch {
      resolve(null)
    }
  })
}

async function hasValidImageSignature(blob: Blob, expected: AvatarOutputMime): Promise<boolean> {
  if (blob.size < 12) return false
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer())
  if (expected === 'image/webp') {
    return (
      head[0] === 0x52 &&
      head[1] === 0x49 &&
      head[2] === 0x46 &&
      head[3] === 0x46 &&
      head[8] === 0x57 &&
      head[9] === 0x45 &&
      head[10] === 0x42 &&
      head[11] === 0x50
    )
  }
  return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff
}

async function encodeCanvasBlob(
  canvas: HTMLCanvasElement,
  quality: number,
  preferredMime: AvatarOutputMime,
): Promise<{ blob: Blob; mime: AvatarOutputMime }> {
  if (preferredMime === 'image/webp') {
    const webpBlob = await canvasToBlobRaw(canvas, 'image/webp', quality)
    if (webpBlob && webpBlob.type === 'image/webp' && (await hasValidImageSignature(webpBlob, 'image/webp'))) {
      return { blob: webpBlob, mime: 'image/webp' }
    }
  }

  const opaqueCanvas = createOpaqueWhiteCanvas(canvas)
  const jpgBlob = await canvasToBlobRaw(opaqueCanvas, 'image/jpeg', quality)
  if (jpgBlob && (await hasValidImageSignature(jpgBlob, 'image/jpeg'))) {
    return { blob: jpgBlob, mime: 'image/jpeg' }
  }

  throw new Error('Profil fotoğrafı sıkıştırılamadı. Lütfen farklı bir görsel deneyin.')
}

/**
 * Profil fotoğrafını merkezden 1:1 kare kırparak (`cover` mantığıyla bozulmadan)
 * 512x512 boyutta WebP (desteklenmiyorsa veya istenirse JPEG) formatında sıkıştırır
 * ve 1 MB sınırının altında üretir.
 */
export async function compressAvatarImageFile(
  file: File,
  maxSize = 512,
  quality = 0.84,
  preferredMime: AvatarOutputMime = 'image/webp',
): Promise<File> {
  const canvas = await renderSquareAvatarCanvas(file, maxSize)
  const qualitySteps = [quality, 0.76, 0.66, 0.54, 0.42]

  let encoded = await encodeCanvasBlob(canvas, qualitySteps[0]!, preferredMime)
  for (let i = 1; i < qualitySteps.length && encoded.blob.size > TARGET_AVATAR_MAX_BYTES; i++) {
    encoded = await encodeCanvasBlob(canvas, qualitySteps[i]!, encoded.mime)
  }

  if (encoded.blob.size > MAX_AVATAR_UPLOAD_BYTES) {
    throw new Error('Profil fotoğrafı sıkıştırıldıktan sonra dahi 1 MB sınırını aşıyor. Daha sade bir görsel seçin.')
  }

  const ext = encoded.mime === 'image/webp' ? 'webp' : 'jpg'
  return new File([encoded.blob], `avatar.${ext}`, {
    type: encoded.mime,
    lastModified: Date.now(),
  })
}

/** Dosya uzantısından doküman formatını algılar */
export function detectDocumentFormat(filename: string): DocumentFormat {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.ppt') || lower.endsWith('.pptx')) return 'PPTX'
  if (lower.endsWith('.doc') || lower.endsWith('.docx')) return 'DOCX'
  return 'PDF'
}
