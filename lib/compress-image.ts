const MAX_EDGE = 1200;
const JPEG_QUALITY = 0.8;

/** Recipe photos: a sharp master for large views and a lighter display copy. */
const PHOTO_MASTER_EDGE = 2048;
const PHOTO_MASTER_QUALITY = 0.86;
const PHOTO_DISPLAY_EDGE = 1280;
const PHOTO_DISPLAY_QUALITY = 0.82;
// Both files go up in one request; serverless bodies cap out around 4.5 MB.
const PHOTO_MASTER_MAX_BYTES = 3_000_000;
const PHOTO_DISPLAY_MAX_BYTES = 1_000_000;

type JpegMeta = {
  width: number;
  height: number;
  orientation: number;
};

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
};

function readExifOrientation(
  view: DataView,
  start: number,
  length: number,
): number | null {
  if (length < 16) return null;
  if (
    view.getUint8(start) !== 0x45 ||
    view.getUint8(start + 1) !== 0x78 ||
    view.getUint8(start + 2) !== 0x69 ||
    view.getUint8(start + 3) !== 0x66 ||
    view.getUint16(start + 4) !== 0
  ) {
    return null;
  }

  const tiff = start + 6;
  const endian = view.getUint16(tiff);
  const little = endian === 0x4949;
  if (!little && endian !== 0x4d4d) return null;

  const u16 = (offset: number) => view.getUint16(offset, little);
  const u32 = (offset: number) => view.getUint32(offset, little);

  if (u16(tiff + 2) !== 0x002a) return null;
  const ifd0 = tiff + u32(tiff + 4);
  if (ifd0 < tiff || ifd0 + 2 > view.byteLength) return null;

  const count = u16(ifd0);
  for (let i = 0; i < count; i++) {
    const entry = ifd0 + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      if (value >= 1 && value <= 8) return value;
    }
  }
  return 1;
}

function readJpegMeta(buffer: ArrayBuffer): JpegMeta | null {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;

  let offset = 2;
  let orientation = 1;
  let width = 0;
  let height = 0;

  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);

    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }

    const size = view.getUint16(offset + 2);
    if (size < 2 || offset + 2 + size > view.byteLength) break;

    if (marker === 0xe1) {
      const parsed = readExifOrientation(view, offset + 4, size - 2);
      if (parsed != null) orientation = parsed;
    }

    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 9 <= view.byteLength) {
        height = view.getUint16(offset + 5);
        width = view.getUint16(offset + 7);
      }
    }

    offset += 2 + size;
  }

  if (!width || !height) return null;
  return { width, height, orientation };
}

function orientedSize(width: number, height: number, orientation: number) {
  return orientation >= 5 && orientation <= 8
    ? { width: height, height: width }
    : { width, height };
}

function sameSize(
  width: number,
  height: number,
  other: { width: number; height: number },
) {
  return width === other.width && height === other.height;
}

async function decodeBitmap(
  file: Blob,
  options?: ImageBitmapOptions,
): Promise<DecodedImage> {
  const bitmap = options
    ? await createImageBitmap(file, options)
    : await createImageBitmap(file);
  return {
    source: bitmap,
    width: bitmap.width,
    height: bitmap.height,
    close: () => bitmap.close(),
  };
}

async function decodeHtmlImage(file: Blob): Promise<DecodedImage> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function orientationToApply(
  decoded: DecodedImage,
  meta: JpegMeta | null,
  decoderAppliesExif: boolean,
): number {
  if (!meta || meta.orientation <= 1 || decoderAppliesExif) return 1;

  const expected = orientedSize(meta.width, meta.height, meta.orientation);
  const matchesRaw = sameSize(decoded.width, decoded.height, meta);
  const matchesOriented = sameSize(decoded.width, decoded.height, expected);

  // Only bake EXIF when the decoder still has stored (unrotated) pixels.
  // If width/height already match the oriented size, applying again rotates 90°.
  if (meta.orientation >= 5 && matchesRaw && !matchesOriented) {
    return meta.orientation;
  }
  if (meta.orientation >= 2 && meta.orientation <= 4 && matchesRaw) {
    return meta.orientation;
  }
  return 1;
}

async function decodeImage(
  file: Blob,
  meta: JpegMeta | null,
): Promise<{ decoded: DecodedImage; orientation: number }> {
  // Prefer raw pixels, then bake EXIF ourselves. `from-image` first can rotate
  // landscape phone photos 90° on iOS when the bitmap size is not swapped.
  const attempts: Array<{
    decode: () => Promise<DecodedImage>;
    decoderAppliesExif: boolean;
  }> = [
    {
      decode: () => decodeBitmap(file, { imageOrientation: "none" }),
      decoderAppliesExif: false,
    },
    {
      decode: () => decodeHtmlImage(file),
      decoderAppliesExif: true,
    },
    {
      decode: () => decodeBitmap(file),
      decoderAppliesExif: true,
    },
  ];

  let lastError: unknown;

  for (const attempt of attempts) {
    try {
      const decoded = await attempt.decode();
      return {
        decoded,
        orientation: orientationToApply(
          decoded,
          meta,
          attempt.decoderAppliesExif,
        ),
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Could not read that photo. Try a JPEG or PNG.");
}

function smoothContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not compress photo");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

/**
 * Halve the image until it is within 2x of the target. One big canvas resize
 * (say 4000px to 1200px) samples too few source pixels and leaves jagged
 * edges and shimmer; halving steps average every pixel.
 */
function stepDown(
  source: CanvasImageSource,
  width: number,
  height: number,
  targetW: number,
  targetH: number,
): { image: CanvasImageSource; width: number; height: number } {
  let image = source;
  let w = width;
  let h = height;
  while (w / 2 >= targetW && h / 2 >= targetH) {
    const next = document.createElement("canvas");
    next.width = Math.max(1, Math.round(w / 2));
    next.height = Math.max(1, Math.round(h / 2));
    smoothContext(next).drawImage(image, 0, 0, next.width, next.height);
    image = next;
    w = next.width;
    h = next.height;
  }
  return { image, width: w, height: h };
}

function drawNormalized(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  orientation: number,
  maxEdge = MAX_EDGE,
) {
  const outW = orientation >= 5 && orientation <= 8 ? srcH : srcW;
  const outH = orientation >= 5 && orientation <= 8 ? srcW : srcH;
  const scale = Math.min(1, maxEdge / Math.max(outW, outH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = ctx.canvas;
  canvas.width = orientation >= 5 && orientation <= 8 ? h : w;
  canvas.height = orientation >= 5 && orientation <= 8 ? w : h;

  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, w, 0);
      break;
    case 3:
      ctx.transform(-1, 0, 0, -1, w, h);
      break;
    case 4:
      ctx.transform(1, 0, 0, -1, 0, h);
      break;
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.transform(0, 1, -1, 0, h, 0);
      break;
    case 7:
      ctx.transform(0, -1, -1, 0, h, w);
      break;
    case 8:
      ctx.transform(0, -1, 1, 0, 0, w);
      break;
    default:
      break;
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const reduced = stepDown(source, srcW, srcH, w, h);
  ctx.drawImage(reduced.image, 0, 0, reduced.width, reduced.height, 0, 0, w, h);
}

export async function canvasToJpeg(
  canvas: HTMLCanvasElement,
  quality = JPEG_QUALITY,
): Promise<Blob> {
  const out = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
  if (!out) throw new Error("Could not compress photo");
  return out;
}

export async function loadOrientedImage(
  file: File,
  maxEdge = MAX_EDGE,
): Promise<HTMLCanvasElement> {
  const meta = readJpegMeta(await file.arrayBuffer());
  const { decoded, orientation } = await decodeImage(file, meta);

  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not compress photo");
    drawNormalized(
      ctx,
      decoded.source,
      decoded.width,
      decoded.height,
      orientation,
      maxEdge,
    );
    return canvas;
  } finally {
    decoded.close();
  }
}

export async function compressImage(
  file: File,
  options?: { maxEdge?: number; quality?: number },
): Promise<Blob> {
  return canvasToJpeg(
    await loadOrientedImage(file, options?.maxEdge),
    options?.quality,
  );
}

function resizeCanvas(source: HTMLCanvasElement, maxEdge: number): HTMLCanvasElement {
  const scale = Math.min(1, maxEdge / Math.max(source.width, source.height));
  if (scale === 1) return source;
  const w = Math.max(1, Math.round(source.width * scale));
  const h = Math.max(1, Math.round(source.height * scale));
  const reduced = stepDown(source, source.width, source.height, w, h);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  smoothContext(canvas).drawImage(
    reduced.image,
    0,
    0,
    reduced.width,
    reduced.height,
    0,
    0,
    w,
    h,
  );
  return canvas;
}

/** JPEG at `quality`, stepping quality and then size down until it fits. */
async function jpegWithin(
  canvas: HTMLCanvasElement,
  quality: number,
  maxBytes: number,
): Promise<Blob> {
  let current = canvas;
  for (let attempt = 0; attempt < 4; attempt++) {
    for (const q of [quality, quality - 0.08, quality - 0.16]) {
      const blob = await canvasToJpeg(current, q);
      if (blob.size <= maxBytes) return blob;
    }
    current = resizeCanvas(current, Math.round(Math.max(current.width, current.height) * 0.8));
  }
  throw new Error("Photo is too large");
}

export type PreparedPhoto = {
  /** ~2048px long edge, for the recipe page and future re-edits. */
  master: Blob;
  /** ~1280px long edge, for cards and thumbnails. */
  display: Blob;
};

/**
 * Turn a picked photo into the two files we store. Both are encoded once from
 * the same uncompressed pixels, so neither is a JPEG of a JPEG.
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const master = await loadOrientedImage(file, PHOTO_MASTER_EDGE);
  const display = resizeCanvas(master, PHOTO_DISPLAY_EDGE);
  const [masterBlob, displayBlob] = await Promise.all([
    jpegWithin(master, PHOTO_MASTER_QUALITY, PHOTO_MASTER_MAX_BYTES),
    jpegWithin(display, PHOTO_DISPLAY_QUALITY, PHOTO_DISPLAY_MAX_BYTES),
  ]);
  return { master: masterBlob, display: displayBlob };
}
