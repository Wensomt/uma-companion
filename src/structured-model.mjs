export function structuredModel(ai) {
  let queue = Promise.resolve();
  return function call(instruction, data, schema, { maxTokens = 130, signal } = {}) {
    async function perform() {
      if (signal?.aborted) throw new Error('Model request cancelled.');
      const endpoint = await ai.connect();
      if (!endpoint) throw new Error('Local model unavailable.');
      const origin = new URL(endpoint);
      if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || origin.username || origin.password) {
        throw new Error('Expected local inference endpoint.');
      }
      const deadline = AbortSignal.timeout(45000);
      const response = await fetch(new URL('/v1/chat/completions', origin), {
        method: 'POST', redirect: 'error', signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ temperature: 0.1, max_tokens: maxTokens,
          response_format: { type: 'json_schema', schema: { type: 'object', additionalProperties: false, ...schema } },
          messages: [{ role: 'system', content: instruction }, { role: 'user', content: JSON.stringify(data) }],
        }),
      });
      if (!response.ok) throw new Error('Local model rejected the request.');
      const dataOut = await response.json();
      return JSON.parse(dataOut.choices?.[0]?.message?.content);
    }
    const next = queue.then(perform);
    queue = next.catch(() => {});
    return next;
  };
}
