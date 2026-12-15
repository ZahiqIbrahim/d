import jpeg from "jpeg-js";

const palette = ["#785340", "#375966", "#826225", "#536746", "#843f47"];
const maxBytes = 512 * 1024;
const retryMs = 24 * 60 * 60 * 1000;

export function coverFallback(id) {
  return palette[id.id[11] % palette.length];
}

function trustedImageHost(url) {
  return url.protocol === "https:" && !url.username && !url.password && !url.port &&
    (url.hostname === "covers.openlibrary.org" || url.hostname === "archive.org" ||
      url.hostname.endsWith(".archive.org"));
}

async function downloadCover(coverUrl) {
  if (!coverUrl) return;
  let url = new URL(coverUrl);
  const cover = url.pathname.match(/^\/b\/id\/(\d+)-[SML]\.jpg$/);
  if (url.hostname !== "covers.openlibrary.org" || !trustedImageHost(url) || !cover) return;
  url = new URL("/b/id/" + cover[1] + "-S.jpg?default=false", url.origin);
  const signal = AbortSignal.timeout(5000);

  for (let redirects = 0; redirects <= 4; redirects++) {
    if (!trustedImageHost(url)) return;
    const response = await fetch(url, { redirect: "manual", signal });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("Location");
      await response.body?.cancel();
      if (!location) return;
      url = new URL(location, url);
      continue;
    }
    if (!response.ok || Number(response.headers.get("Content-Length")) > maxBytes ||
        !response.headers.get("Content-Type")?.toLowerCase().startsWith("image/jpeg")) {
      await response.body?.cancel();
      return;
    }

    const reader = response.body?.getReader();
    if (!reader) return;
    const bytes = new Uint8Array(maxBytes);
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return bytes.subarray(0, size);
        if (size + value.length > maxBytes) return;
        bytes.set(value, size);
        size += value.length;
      }
    } finally {
      await reader.cancel();
    }
  }
}

function dominantColor({ data, width, height }) {
  if (width < 2 || height < 2) return;
  const counts = new Uint32Array(17 ** 3);
  const stride = Math.max(1, Math.ceil(Math.sqrt(width * height / 10000)));
  let dominant = 0;
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const offset = (y * width + x) * 3;
      const red = Math.round(data[offset] / 16);
      const green = Math.round(data[offset + 1] / 16);
      const blue = Math.round(data[offset + 2] / 16);
      const bucket = red * 17 ** 2 + green * 17 + blue;
      if (++counts[bucket] > counts[dominant]) dominant = bucket;
    }
  }
  const components = [Math.floor(dominant / 17 ** 2), Math.floor(dominant / 17) % 17, dominant % 17];
  return "#" + components.map(level => Math.min(255, level * 16).toString(16).padStart(2, "0")).join("");
}

export async function getCoverColor(coverUrl) {
  try {
    const bytes = await downloadCover(coverUrl);
    if (bytes?.length) {
      return dominantColor(jpeg.decode(bytes, {
        useTArray: true, formatAsRGBA: false, maxMemoryUsageInMB: 24, maxResolutionInMP: 1,
      }));
    }
  } catch {
    // A missing, slow, or malformed cover should not block adding the book.
  }
}

export function fallbackRetryAt() {
  return new Date(Date.now() + retryMs);
}

export async function refreshCoverColors(collection, books) {
  const now = new Date();
  const candidates = books.filter(book => book.coverUrl && palette.includes(book.coverColor) &&
    (!book.coverColorRetryAt || book.coverColorRetryAt <= now)).slice(0, 3);
  await Promise.all(candidates.map(async book => {
    const color = await getCoverColor(book.coverUrl);
    const filter = { _id: book._id, coverColor: book.coverColor, coverUrl: book.coverUrl };
    try {
      const update = color
        ? { $set: { coverColor: color }, $unset: { coverColorRetryAt: "" } }
        : { $set: { coverColorRetryAt: fallbackRetryAt() } };
      const result = await collection.updateOne(filter, update);
      if (color && result.matchedCount) book.coverColor = color;
    } catch {
      // A refresh failure should still return the original shelf.
    }
  }));
}
