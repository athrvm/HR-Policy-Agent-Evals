import test from 'node:test';
import assert from 'node:assert/strict';
import { ChatClient } from '../main/infrastructure/ChatClient.js';

const geminiUrl = 'https://generativelanguage.googleapis.com/v1beta/openai';

function mockGemini(t, respond) {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer mock-key');
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json(await respond(url, JSON.parse(options.body)));
  });
  return new ChatClient({ apiKey: 'mock-key', model: 'mock-chat', embeddingModel: 'mock-embed' });
}

test('Google embeddings preserve policy order and the judge requests structured JSON', async t => {
  const schema = {
    type: 'object',
    properties: { relevance: { type: 'integer' } },
    required: ['relevance'],
    additionalProperties: false,
  };
  const client = mockGemini(t, (url, body) => {
    if (url === `${geminiUrl}/embeddings`) {
      assert.equal(body.model, 'mock-embed');
      assert.equal(typeof body.input, 'string');
      return { data: [{ index: 0, embedding: [body.input.length] }] };
    }
    assert.equal(url, `${geminiUrl}/chat/completions`);
    assert.equal(body.model, 'mock-chat');
    assert.equal(body.response_format.type, 'json_schema');
    assert.deepEqual(body.response_format.json_schema.schema, schema);
    assert.equal(body.tools, undefined);
    assert.equal(body.temperature, undefined);
    return { choices: [{ message: { role: 'assistant', content: '{"relevance":5}' } }] };
  });

  assert.deepEqual(await client.embed(['leave', 'expense', 'remote']), [[5], [7], [6]]);
  const reply = await client.complete([{ role: 'user', content: 'Judge this answer' }], [], schema);
  assert.deepEqual(JSON.parse(reply.content), { relevance: 5 });
});

test('Google receives per-tool parameter schemas, results, and complete signed assistant turn', async t => {
  const registry = {
    getLeaveBalance: {
      description: 'Get employee leave balance.',
      argumentName: 'employeeId',
      argumentDescription: 'Employee ID such as EMP-104',
      execute: id => `Balance for ${id}`,
    },
    getReimbursementAmount: {
      description: 'Get expense claim reimbursement.',
      argumentName: 'claimId',
      argumentDescription: 'Expense claim ID such as EXP-201',
      execute: id => `Claim for ${id}`,
    },
  };
  const assistantTurn = {
    role: 'assistant',
    content: null,
    tool_calls: [
      {
        id: 'leave-call',
        type: 'function',
        function: { name: 'getLeaveBalance', arguments: '{"employeeId":"EMP-104"}' },
        extra_content: { google: { thought_signature: 'mock-signature' } },
      },
      {
        id: 'expense-call',
        type: 'function',
        function: { name: 'getReimbursementAmount', arguments: '{"claimId":"EXP-201"}' },
      },
    ],
  };

  const client = mockGemini(t, (url, body) => {
    assert.equal(url, `${geminiUrl}/chat/completions`);
    const messages = body.messages;
    assert.deepEqual(messages.slice(0, 2), [
      { role: 'system', content: 'Policy' },
      { role: 'user', content: 'Check EMP-104 and EXP-201' },
    ]);
    assert.deepEqual(
      body.tools.map(tool => tool.function.parameters.required),
      [['employeeId'], ['claimId']],
    );
    if (messages.length === 2) return { choices: [{ message: assistantTurn }] };
    assert.deepEqual(messages.slice(2), [
      assistantTurn,
      { role: 'tool', tool_call_id: 'leave-call', content: 'Balance for EMP-104' },
      { role: 'tool', tool_call_id: 'expense-call', content: 'Claim for EXP-201' },
    ]);
    return { choices: [{ message: { role: 'assistant', content: 'Both records checked.' } }] };
  });

  assert.equal(await client.chat('Policy', 'Check EMP-104 and EXP-201', registry), 'Both records checked.');
});

test('propagates Google API failure, empty messages, and timeout', async t => {
  const client = new ChatClient({ apiKey: 'mock-key' });
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 429 }));
  await assert.rejects(client.embed(['policy']), /gemini embeddings failed \(HTTP 429\)/);

  fetch.mock.mockImplementation(async () => Response.json({ choices: [] }));
  await assert.rejects(client.complete([]), /Model returned no message/);

  fetch.mock.mockImplementation(async () => Response.json({ choices: [{ message: { content: ' ' } }] }));
  await assert.rejects(client.chat('Policy', 'Question', {}), /empty answer/);

  fetch.mock.mockImplementation(async () => Response.json({ data: [] }));
  await assert.rejects(client.embed(['policy']), /no embedding/);

  const timedOut = new DOMException('Mock provider timed out', 'TimeoutError');
  t.mock.method(AbortSignal, 'timeout', ms => {
    assert.equal(ms, 60000);
    return AbortSignal.abort(timedOut);
  });
  fetch.mock.mockImplementation(async (url, { signal }) => signal.throwIfAborted());
  await assert.rejects(client.complete([]), { name: 'TimeoutError' });
});

test('rejects unregistered tool names and malformed or mismatched tool arguments', async () => {
  const client = new ChatClient({ apiKey: 'mock-key' });
  const registry = {
    getLeaveBalance: {
      argumentName: 'employeeId',
      execute: () => assert.fail('Invalid call executed'),
    },
  };

  for (const [name, args] of [
    ['toString', '{"employeeId":"EMP-104"}'],
    ['getLeaveBalance', '{'],
    ['getLeaveBalance', 'null'],
    ['getLeaveBalance', '{}'],
    ['getLeaveBalance', '{"wrongKey":"EMP-104"}'],
    ['getLeaveBalance', '{"employeeId":" "}'],
  ]) {
    client.complete = async () => ({ tool_calls: [{ id: 'call', function: { name, arguments: args } }] });
    await assert.rejects(client.chat('Policy', 'Question', registry), /Invalid model tool call/);
  }
});

test('requires a Gemini API key', () => {
  assert.throws(() => new ChatClient({ apiKey: '' }), /Set GEMINI_API_KEY/);
});
