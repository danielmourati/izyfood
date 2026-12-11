/** Logos stay proportional and transparent, with bounded upload size. */
export const LOGO_MAX_BYTES = 512 * 1024;
export const LOGO_MAX_DIMENSION = 1024;
export function logoDimensions(width: number, height: number, max = LOGO_MAX_DIMENSION) {
  if (width <= 0 || height <= 0) throw new Error('A imagem não possui dimensões válidas.');
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export async function compressLogo(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) throw new Error('Selecione um arquivo de imagem válido.');
  if (file.size > 20 * 1024 * 1024) throw new Error('Selecione uma imagem de até 20 MB.');
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      const timer = setTimeout(() => { img.src = ''; reject(new Error('A imagem demorou para abrir. Tente um arquivo PNG, JPG ou WebP.')); }, 15000);
      img.onload = () => { clearTimeout(timer); resolve(img); };
      img.onerror = () => { clearTimeout(timer); reject(new Error('Não foi possível abrir esta imagem. Use PNG, JPG ou WebP.')); };
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Não foi possível preparar a imagem neste navegador.');
    for (const max of [1024, 768, 512, 256]) {
      const size = logoDimensions(image.naturalWidth, image.naturalHeight, max);
      canvas.width = size.width; canvas.height = size.height;
      context.drawImage(image, 0, 0, size.width, size.height);
      for (const quality of [0.85, 0.7, 0.55]) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
        if (!blob) throw new Error('Não foi possível comprimir a imagem. Tente outro arquivo.');
        if (blob.size <= LOGO_MAX_BYTES) {
          const extension = blob.type === 'image/webp' ? 'webp' : 'png';
          return new File([blob], `logo.${extension}`, { type: blob.type || 'image/png' });
        }
      }
    }
    throw new Error('Não foi possível reduzir o logo para até 512 KB. Tente uma imagem mais simples.');
  } finally { URL.revokeObjectURL(url); }
}
