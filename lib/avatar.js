const avatarPattern = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/;

export function normalizeAvatar(value) {
  return typeof value === "string" && value.length <= 150000 && avatarPattern.test(value) ? value : "";
}

export async function prepareAvatar(file) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error("Choose a PNG, JPEG or WebP image up to 8 MB.");
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This image could not be opened.");
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 192;
    canvas.height = 192;
    const edge = Math.min(bitmap.width, bitmap.height);
    canvas.getContext("2d").drawImage(bitmap, (bitmap.width - edge) / 2, (bitmap.height - edge) / 2, edge, edge, 0, 0, 192, 192);
    const avatar = normalizeAvatar(canvas.toDataURL("image/webp", .85));
    if (!avatar) throw new Error("This image could not be saved as an avatar.");
    return avatar;
  } finally {
    bitmap.close();
  }
}