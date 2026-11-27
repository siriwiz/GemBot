const imageTypes = new Set(["image/png", "image/jpeg", "image/webp"]);
const maxImageUrlLength = 240_000;
const imageData = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

export function chatImageSource(value) {
  return typeof value === "string" && value.length <= maxImageUrlLength && imageData.test(value) ? value : "";
}

export function visionImages(value) {
  if (!Array.isArray(value) || value.length > 4 || value.some(image => !chatImageSource(image))) {
    throw new Error("Use up to four valid PNG, JPEG or WebP attachments.");
  }
  return value;
}

export function claudeImage(image) {
  const [,mediaType,data] = image.match(imageData);
  return { type: "image", source: { type: "base64", media_type: mediaType, data } };
}

export async function prepareChatImage(file) {
  if (!imageTypes.has(file.type) || file.size > 12_000_000) {
    throw new Error("Choose a PNG, JPEG or WebP image up to 12 MB.");
  }
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error("This image could not be opened."); }
  try {
    const canvas = document.createElement("canvas");
    const dimension = Math.max(bitmap.width, bitmap.height);
    for (const [edge, quality] of [[1600, .86], [1280, .78], [960, .72], [720, .7], [512, .65]]) {
      const scale = Math.min(1, edge / dimension);
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d", { alpha: false });
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const image = chatImageSource(canvas.toDataURL("image/jpeg", quality));
      if (image) return { name: file.name, image };
    }
    throw new Error("This image is too large to attach.");
  } finally { bitmap.close(); }
}
