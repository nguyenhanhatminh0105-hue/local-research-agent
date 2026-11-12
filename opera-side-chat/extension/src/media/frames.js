// Images and video for the model. It sees still images only, so videos become a few frames.

export const MAX_IMAGE_SIDE = 1280;
export const MAX_FRAMES = 12;

export function scaleDims(w, h, max = MAX_IMAGE_SIDE) {
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}

export function evenlySpacedTimes(durationSec, max = MAX_FRAMES) {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return [0];
  const count = Math.min(max, Math.max(1, Math.ceil(durationSec)));
  return Array.from({ length: count }, (_, i) => (durationSec * (i + 0.5)) / count);
}

function drawToDataUrl(source, width, height) {
  const { w, h } = scaleDims(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(source, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export async function scaleImageToDataUrl(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    return drawToDataUrl(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

const once = (target, event) => new Promise((resolve, reject) => {
  target.addEventListener(event, resolve, { once: true });
  target.addEventListener('error', () => reject(new Error('This video could not be read.')), { once: true });
});

// Recordings made in the browser report an endless duration until you seek far past the end.
async function realDuration(video) {
  if (Number.isFinite(video.duration)) return video.duration;
  video.currentTime = 1e9;
  await once(video, 'seeked');
  const duration = Number.isFinite(video.duration) ? video.duration : video.currentTime;
  video.currentTime = 0;
  await once(video, 'seeked');
  return duration;
}

export async function videoToFrames(blob) {
  const video = document.createElement('video');
  video.muted = true;
  video.preload = 'auto';
  video.src = URL.createObjectURL(blob);
  try {
    await once(video, 'loadeddata');
    const frames = [];
    for (const t of evenlySpacedTimes(await realDuration(video))) {
      video.currentTime = t;
      await once(video, 'seeked');
      frames.push({ t: Math.round(t * 10) / 10, dataUrl: drawToDataUrl(video, video.videoWidth, video.videoHeight) });
    }
    return frames;
  } finally {
    URL.revokeObjectURL(video.src);
  }
}

export async function cropDataUrl(dataUrl, rect) {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(rect.w));
  canvas.height = Math.max(1, Math.round(rect.h));
  canvas.getContext('2d').drawImage(bitmap, rect.x, rect.y, rect.w, rect.h, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return scaleImageToDataUrl(await new Promise((resolve) => canvas.toBlob(resolve, 'image/png')));
}
