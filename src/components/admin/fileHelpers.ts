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

const MAX_AVATAR_UPLOAD_BYTES = 1 * 1024 * 1024 // 1 MB
const MAX_RAW_AVATAR_INPUT_BYTES = 15 * 1024 * 1024 // 15 MB

function renderSquareAvatarCanvas(file: File, maxSize: number): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const mime = file.type.toLowerCase().trim()
    if (!mime.startsWith('image/') || mime === 'image/svg+xml') {
      reject(new Error('Lütfen geçerli bir görsel dosyası (PNG, JPG veya WebP) seçin.'))
      return
    }
    if (file.size > MAX_RAW_AVATAR_INPUT_BYTES) {
      reject(new Error('Seçilen görsel çok büyük (en fazla 15 MB). Lütfen daha küçük bir fotoğraf seçin.'))
      return
    }

    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('Görsel işlenemedi. Farklı bir fotoğraf deneyin.'))
    }
    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      const srcW = img.naturalWidth || img.width
      const srcH = img.naturalHeight || img.height
      if (srcW < 1 || srcH < 1) {
        reject(new Error('Geçersiz görsel boyutu.'))
        return
      }
      const cropSide = Math.min(srcW, srcH)
      const sx = Math.floor((srcW - cropSide) / 2)
      const sy = Math.floor((srcH - cropSide) / 2)
      const outSide = Math.max(1, Math.min(maxSize, cropSide))

      const canvas = document.createElement('canvas')
      canvas.width = outSide
      canvas.height = outSide
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('Tarayıcı görsel sıkıştırmayı desteklemiyor.'))
        return
      }
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, sx, sy, cropSide, cropSide, 0, 0, outSide, outSide)
      resolve(canvas)
    }
    img.src = objectUrl
  })
}

function encodeCanvasBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (webpBlob) => {
        if (webpBlob && webpBlob.type === 'image/webp') {
          resolve(webpBlob)
          return
        }
        canvas.toBlob(
          (jpgBlob) => {
            if (jpgBlob) resolve(jpgBlob)
            else reject(new Error('Profil fotoğrafı sıkıştırılamadı.'))
          },
          'image/jpeg',
          quality,
        )
      },
      'image/webp',
      quality,
    )
  })
}

/**
 * Profil fotoğrafını merkezden 1:1 kare kırparak en fazla 512x512 boyutta
 * WebP (desteklenmiyorsa JPEG) olarak sıkıştırır ve 1 MB sınırının altında üretir.
 */
export async function compressAvatarImageFile(
  file: File,
  maxSize = 512,
  quality = 0.85,
): Promise<File> {
  const canvas = await renderSquareAvatarCanvas(file, maxSize)
  let blob = await encodeCanvasBlob(canvas, quality)
  if (blob.size > MAX_AVATAR_UPLOAD_BYTES * 0.92) {
    blob = await encodeCanvasBlob(canvas, 0.68)
  }
  if (blob.size > MAX_AVATAR_UPLOAD_BYTES) {
    throw new Error('Profil fotoğrafı sıkıştırıldıktan sonra dahi 1 MB sınırını aşıyor. Daha sade bir görsel seçin.')
  }
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg'
  return new File([blob], `avatar.${ext}`, {
    type: blob.type || 'image/webp',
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
