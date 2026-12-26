// Enforce the limit as bytes arrive, even without a Content-Length header.
export async function readJson(request) {
  const tooLarge = { status: 413, error: "Request too large." };
  if (Number(request.headers.get("Content-Length")) > 4096) return tooLarge;
  try {
    const reader = request.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0, text = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        reader.cancel().catch(() => {});
        return tooLarge;
      }
      text += decoder.decode(value, { stream: true });
    }
    return { value: JSON.parse(text + decoder.decode()) };
  } catch {
    return { status: 400, error: "Invalid JSON." };
  }
}
