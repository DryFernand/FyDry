export type SupportedReceiptMime = "image/webp" | "image/jpeg" | "image/png";

const ALLOWED_INPUT_TYPES = new Set<string>(["image/jpeg", "image/png", "image/webp"]);
const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_DIMENSION = 1600;
const QUALITY = 0.82;

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: SupportedReceiptMime,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("No se pudo leer la imagen seleccionada."));
    };
    img.src = objectUrl;
  });
}

/**
 * Comprime una imagen de recibo en el navegador usando canvas.toBlob.
 * Redimensiona a un máximo de 1600px en el lado mayor, intenta image/webp y cae a image/jpeg.
 */
export async function compressReceiptImage(
  file: File
): Promise<{ blob: Blob; contentType: SupportedReceiptMime }> {
  if (!ALLOWED_INPUT_TYPES.has(file.type)) {
    throw new Error("Formato no compatible. Usa una imagen JPG, PNG o WebP.");
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error("La imagen no puede superar los 20 MB.");
  }

  const img = await loadImageFromFile(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;

  if (!srcWidth || !srcHeight) {
    throw new Error("La imagen seleccionada está vacía o dañada.");
  }

  const scale = Math.min(1, MAX_DIMENSION / Math.max(srcWidth, srcHeight));
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Tu navegador no permite procesar imágenes en este momento.");
  }
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const webpBlob = await canvasToBlob(canvas, "image/webp", QUALITY);
  if (webpBlob && webpBlob.type === "image/webp") {
    return { blob: webpBlob, contentType: "image/webp" };
  }

  const jpegBlob = await canvasToBlob(canvas, "image/jpeg", QUALITY);
  if (jpegBlob) {
    return { blob: jpegBlob, contentType: "image/jpeg" };
  }

  return {
    blob: file,
    contentType: file.type as SupportedReceiptMime,
  };
}
