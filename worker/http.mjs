export function requireValue(condition, status, message) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

export function text(value, max, label) {
  requireValue(typeof value === "string" && value.length <= max, 400, "Invalid " + label);
  return value;
}

export async function jsonBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return {};
  const decoder = new TextDecoder();
  let size = 0;
  let input = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      requireValue(size <= 16384, 413, "Request too large");
      input += decoder.decode(value, { stream: true });
    }
    const value = JSON.parse(input + decoder.decode() || "{}");
    requireValue(value && typeof value === "object" && !Array.isArray(value), 400, "Expected a JSON object");
    return value;
  } catch (error) {
    if (error instanceof SyntaxError) requireValue(false, 400, "Invalid JSON");
    throw error;
  } finally {
    await reader.cancel();
  }
}
