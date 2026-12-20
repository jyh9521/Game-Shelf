export function formatApiError(
  status: number,
  value: { error?: string; details?: string[] },
  retryAfter: string | null,
): string {
  const base = value.details?.join("；") ?? value.error ?? "请求失败";
  if (status === 429 && retryAfter) {
    const seconds = Number(retryAfter.trim());
    if (Number.isFinite(seconds) && seconds > 0) {
      const wait =
        seconds >= 60 ? `约 ${Math.ceil(seconds / 60)} 分钟` : `${Math.ceil(seconds)} 秒`;
      return `${base}（建议等待${wait}后再试；等待期间本地游戏库仍可正常使用）`;
    }
  }
  return base;
}

export async function api<T>(path: string, method = "GET", data?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    headers:
      method === "GET" ? {} : { "Content-Type": "application/json", "x-gameshelf-request": "1" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const value = await response.json();
  if (!response.ok)
    throw new Error(formatApiError(response.status, value, response.headers.get("Retry-After")));
  return value;
}

/** Uploads an image file to this instance and returns its /api/media URL. */
export async function uploadImage(file: File): Promise<string> {
  const response = await fetch("/api/media", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/octet-stream", "x-gameshelf-request": "1" },
    body: file,
  });
  const value = await response.json();
  if (!response.ok) throw new Error(formatApiError(response.status, value, null));
  return value.url;
}
