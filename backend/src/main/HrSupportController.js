const MAX_BODY_BYTES = 65536;

async function readBoundedBody(request) {
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES) {
      const error = new Error('Request too large');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function extractMessage(request) {
  const url = new URL(request.originalUrl, 'http://localhost');
  const queryMessage = url.searchParams.get('message');
  if (queryMessage !== null) return queryMessage;

  if (request.is('application/x-www-form-urlencoded')) {
    const body = await readBoundedBody(request);
    return new URLSearchParams(body).get('message');
  }

  if (request.is('application/json')) {
    const body = await readBoundedBody(request);
    let parsed;
    try { parsed = JSON.parse(body); }
    catch {
      const error = new Error('Invalid JSON body');
      error.statusCode = 400;
      throw error;
    }
    return typeof parsed?.message === 'string' ? parsed.message : null;
  }

  return null;
}

export class HrSupportController {
  constructor(supportService) {
    this.supportService = supportService;
  }

  async chat(message) {
    return this.supportService.chat(message);
  }

  async handle(request, response) {
    let message;
    try {
      message = await extractMessage(request);
    } catch (error) {
      const status = error.statusCode ?? 400;
      return response.status(status).json({ error: error.message });
    }

    if (!message?.trim()) {
      return response.status(400).json({ error: 'message is required' });
    }

    try {
      return response.json(await this.chat(message));
    } catch (error) {
      console.error(error.message);
      return response.status(502).json({ error: 'Unable to generate a support response' });
    }
  }
}
