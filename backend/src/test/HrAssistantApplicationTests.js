import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { FakeClient } from './FakeClient.js';
import { createApplication } from '../main/HrAssistantApplication.js';
import { resources } from '../main/HrSupportService.js';

test('embeds each HR policy with its source and sends only the retrieved policy to chat', async () => {
  const client = new FakeClient();
  const inputs = [];
  const embed = client.embed.bind(client);
  client.embed = texts => { inputs.push(...texts); return embed(texts); };

  const { supportService } = await createApplication(client);
  for (const [index, name] of [
    'expense-reimbursement-policy.txt',
    'leave-policy.txt',
    'remote-work-policy.txt',
  ].entries()) {
    const policy = await readFile(new URL(`knowledge/${name}`, resources), 'utf8');
    assert.equal(inputs[index], `source: ${name}\n\n${policy}`);
  }

  const question = 'Can EMP-104 carry forward unused leave, or does it expire?';
  const response = await supportService.chat(question);
  assert.equal(inputs[3], question);

  const policy = await readFile(new URL('knowledge/leave-policy.txt', resources), 'utf8');
  const prompt = await readFile(new URL('system-prompt.txt', resources), 'utf8');
  assert.equal(response.context, `SOURCE: leave-policy.txt\n${policy}\n\n`);
  assert.equal(client.requests[0][0].content, prompt + response.context);
  assert.equal(response.toolArguments.getLeaveBalance, 'EMP-104');
  assert.match(response.answer, /8 unused annual leave days/);

  client.embed = async () => [[-1, -1, -1]];
  const unmatched = await supportService.chat('What is the status of LRQ-301?');
  assert.deepEqual(unmatched.retrievedDocuments, []);
  assert.equal(unmatched.context, '');
  assert.deepEqual(unmatched.toolsUsed, ['getLeaveRequestStatus']);
});

test('handles RAG queries, all 3 HR tools, response fields, and concurrent request isolation', async () => {
  const client = new FakeClient();
  const { supportService } = await createApplication(client);

  const ragResponse = await supportService.chat('How many days per week can full-time employees work remotely?');
  assert.deepEqual(ragResponse.retrievedDocuments, ['remote-work-policy.txt']);
  assert.match(ragResponse.context, /2 days per week/);
  assert.deepEqual(ragResponse.toolsUsed, []);
  assert.deepEqual(
    Object.keys(ragResponse).sort(),
    ['answer', 'context', 'retrievedDocuments', 'toolArguments', 'toolResults', 'toolsUsed'],
  );

  for (const [question, toolName, expectedArg, expectedMatch] of [
    ['What is the status of lrq-301?', 'getLeaveRequestStatus', 'LRQ-301', /PENDING manager approval/],
    ['How many unused leave days does EMP-101 have?', 'getLeaveBalance', 'EMP-101', /4 unused annual leave days/],
    ['When will expense EXP-201 be reimbursed?', 'getReimbursementAmount', 'EXP-201', /INR 3450/],
    ['Check leave balance for EMP-999', 'getLeaveBalance', 'EMP-999', /not found/],
  ]) {
    const result = await supportService.chat(question);
    assert.deepEqual(result.toolsUsed, [toolName]);
    assert.equal(result.toolArguments[toolName], expectedArg);
    assert.match(result.answer, expectedMatch);
  }

  const [leaveReq, expense, remotePolicy] = await Promise.all([
    supportService.chat('What is the status of LRQ-302?'),
    supportService.chat('Check claim EXP-203'),
    supportService.chat('What is the remote work policy?'),
  ]);
  assert.deepEqual(leaveReq.toolsUsed, ['getLeaveRequestStatus']);
  assert.deepEqual(expense.toolsUsed, ['getReimbursementAmount']);
  assert.deepEqual(remotePolicy.toolsUsed, []);
});

test('HTTP server exposes /health and /chat with validation and error handling', async t => {
  const client = new FakeClient();
  const { server } = await createApplication(client);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}`;

  const health = await fetch(`${url}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { status: 'ok' });

  const queryRes = await fetch(`${url}/chat?message=Status%20of%20LRQ-301`, { method: 'POST' });
  assert.equal(queryRes.status, 200);
  assert.deepEqual((await queryRes.json()).toolsUsed, ['getLeaveRequestStatus']);

  const formRes = await fetch(`${url}/chat`, {
    method: 'POST',
    body: new URLSearchParams({ message: 'expense reimbursement timeline' }),
  });
  assert.equal(formRes.status, 200);
  assert.deepEqual((await formRes.json()).retrievedDocuments, ['expense-reimbursement-policy.txt']);

  const jsonRes = await fetch(`${url}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'Check balance for EMP-104' }),
  });
  assert.equal(jsonRes.status, 200);
  assert.deepEqual((await jsonRes.json()).toolArguments, { getLeaveBalance: 'EMP-104' });

  assert.equal((await fetch(`${url}/chat`, { method: 'POST' })).status, 400);
  assert.equal((await fetch(`${url}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{bad-json',
  })).status, 400);
  assert.equal((await fetch(`${url}/missing`, { method: 'POST' })).status, 404);

  const oversized = new URLSearchParams({ message: 'x'.repeat(65537) });
  assert.equal((await fetch(`${url}/chat`, { method: 'POST', body: oversized })).status, 413);

  const queryFirst = await fetch(`${url}/chat?message=EMP-104&message=EMP-101`, { method: 'POST', body: oversized });
  assert.deepEqual((await queryFirst.json()).toolArguments, { getLeaveBalance: 'EMP-104' });

  client.complete = async () => { throw new Error('Offline provider failure'); };
  const failure = await fetch(`${url}/chat?message=test`, { method: 'POST' });
  assert.equal(failure.status, 502);
  assert.deepEqual(await failure.json(), { error: 'Unable to generate a support response' });
});

test('rejects invalid model tool calls and bounds tool-call loops', async () => {
  const client = new FakeClient();
  const { supportService } = await createApplication(client);

  client.complete = async () => ({ tool_calls: [{ id: 'bad', function: { name: 'notAllowed', arguments: '{}' } }] });
  await assert.rejects(() => supportService.chat('Check LRQ-301'), /Invalid model tool call/);

  client.complete = async () => ({
    role: 'assistant',
    tool_calls: [{ id: 'repeat', type: 'function', function: { name: 'getLeaveBalance', arguments: '{"employeeId":"EMP-104"}' } }],
  });
  await assert.rejects(() => supportService.chat('Check EMP-104'), /Tool-call limit/);
});

test('UI API endpoints return knowledge overview and mock evaluation report', async t => {
  const { server } = await createApplication(new FakeClient());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const url = `http://127.0.0.1:${server.address().port}`;

  const overviewRes = await fetch(`${url}/api/overview`);
  assert.equal(overviewRes.status, 200);
  const overview = await overviewRes.json();
  assert.equal(overview.policies.length, 3);
  assert.equal(overview.goldenCases.length, 9);
  assert.equal(overview.tools.length, 3);

  const evalRes = await fetch(`${url}/api/eval`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'mock' }),
  });
  assert.equal(evalRes.status, 200);
  const report = await evalRes.json();
  assert.equal(report.mode, 'mock');
  assert.equal(report.total, 9);
  assert.equal(report.passed, 9);
  assert.equal(report.allPassed, true);

  const preflightRes = await fetch(`${url}/chat`, { method: 'OPTIONS' });
  assert.equal(preflightRes.status, 204);
  assert.equal(preflightRes.headers.get('access-control-allow-origin'), '*');
  assert.match(preflightRes.headers.get('access-control-allow-methods'), /POST/);
  assert.match(preflightRes.headers.get('access-control-allow-headers'), /Content-Type/);
});
