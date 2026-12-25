// Server-only. A slow or malformed result must never become a match fact.
export const model = "@cf/ibm-granite/granite-4.0-h-micro";

export async function complete(ai, instruction, input, maxTokens = 32, timeoutMs = 4500) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error("Model timeout")), timeoutMs);
  });
  try {
    const result = await Promise.race([deadline, ai.run(model, {
      messages: [{ role: "system", content: instruction }, { role: "user", content: input }],
      stream: false, temperature: 0, max_tokens: maxTokens,
    })]);
    const choice = result?.choices?.[0];
    const reason = choice?.finish_reason ?? result?.finish_reason;
    const text = choice?.message?.content ?? result?.response;
    if ((reason && reason !== "stop") || typeof text !== "string" ||
        !text.trim() || text.length > 180 || /[\r\n]/.test(text.trim())) {
      throw Error("Invalid model output");
    }
    return text.trim();
  } finally { clearTimeout(timer); }
}
