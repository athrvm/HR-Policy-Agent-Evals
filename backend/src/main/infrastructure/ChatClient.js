import 'dotenv/config';

const geminiUrl = 'https://generativelanguage.googleapis.com/v1beta/openai';
const defaultChatModel = 'gemini-3.8-flash';

export class ChatClient {
  constructor({
    apiKey = process.env.GEMINI_API_KEY,
    model = process.env.GEMINI_CHAT_MODEL ?? defaultChatModel,
    embeddingModel = process.env.GEMINI_EMBEDDING_MODEL ?? 'gemini-embedding-001',
    baseUrl = geminiUrl,
  } = {}) {
    if (!apiKey?.trim()) throw new Error('Set GEMINI_API_KEY before starting the application');
    Object.assign(this, { apiKey, model, embeddingModel, baseUrl });
  }

  async post(path, body) {
    const response = await fetch(`${this.baseUrl}/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error(`gemini ${path} failed (HTTP ${response.status})`);
    return response.json();
  }

  async embed(texts) {
    // Gemini OpenAI-compatible embeddings endpoint accepts one string per call; preserve order.
    return Promise.all(texts.map(async text => {
      const result = await this.post('embeddings', { model: this.embeddingModel, input: text });
      const vector = result.data?.[0]?.embedding;
      if (!Array.isArray(vector) || !vector.length) throw new Error('Gemini returned no embedding');
      return vector;
    }));
  }

  async complete(messages, tools = [], json = false) {
    const body = { model: this.model, messages };
    if (this.model === defaultChatModel) body.temperature = 0.2;
    if (tools.length) body.tools = tools;
    if (json) {
      body.response_format = json === true ? { type: 'json_object' } : {
        type: 'json_schema',
        json_schema: { name: 'judge_result', strict: true, schema: json },
      };
    }
    const result = await this.post('chat/completions', body);
    const message = result.choices?.[0]?.message;
    if (!message) throw new Error('Model returned no message');
    return message;
  }

  async chat(system, question, registry) {
    const messages = [{ role: 'system', content: system }, { role: 'user', content: question }];
    const tools = Object.entries(registry).map(([name, tool]) => {
      const argName = tool.argumentName ?? 'id';
      return {
        type: 'function',
        function: {
          name,
          description: tool.description,
          parameters: {
            type: 'object',
            properties: { [argName]: { type: 'string', description: tool.argumentDescription } },
            required: [argName],
          },
        },
      };
    });

    for (let round = 0; round < 10; round++) {
      const message = await this.complete(messages, tools);
      if (!message.tool_calls?.length) {
        if (!message.content?.trim()) throw new Error('Model returned an empty answer');
        return message.content;
      }
      // Replay the full assistant message verbatim so Gemini opaque thought signatures are preserved.
      messages.push(message);
      for (const call of message.tool_calls) {
        const name = call?.function?.name;
        if (!call?.id || !Object.hasOwn(registry, name)) throw new Error('Invalid model tool call');
        let args;
        try { args = JSON.parse(call.function.arguments); }
        catch { throw new Error('Invalid model tool call arguments'); }
        const tool = registry[name];
        const argName = tool.argumentName ?? 'id';
        const argValue = args?.[argName];
        if (typeof argValue !== 'string' || !argValue.trim()) {
          throw new Error('Invalid model tool call arguments');
        }
        const result = tool.execute(argValue);
        messages.push({ role: 'tool', tool_call_id: call.id, content: result });
      }
    }
    throw new Error('Tool-call limit exceeded');
  }
}
