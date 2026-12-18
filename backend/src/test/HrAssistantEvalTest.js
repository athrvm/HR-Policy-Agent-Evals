import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createApplication } from '../main/HrAssistantApplication.js';
import { resources } from '../main/HrSupportService.js';
import { ChatClient } from '../main/infrastructure/ChatClient.js';
import { EvalCase } from '../main/models/EvalCase.js';
import { JudgeResult } from '../main/models/JudgeResult.js';
import { FakeClient } from './FakeClient.js';

const metrics = ['relevance', 'correctness', 'faithfulness', 'helpfulness', 'hallucinationFree'];
const score = { type: 'integer', minimum: 1, maximum: 5 };
const judgeSchema = {
  type: 'object',
  properties: {
    ...Object.fromEntries(metrics.map(metric => [metric, score])),
    reason: { type: 'string' },
  },
  required: [...metrics, 'reason'],
  additionalProperties: false,
};

async function loadCases() {
  const json = await readFile(new URL('golden-dataset.json', resources), 'utf8');
  return JSON.parse(json).map(data => new EvalCase(data));
}

async function judge(judgeClient, rubric, evalCase, response) {
  const entries = Object.entries(response.toolResults).map(([tool, result]) => `${tool}=${result}`);
  const prompt = `Evaluate the AI answer below.\n\nUSER QUESTION:\n${evalCase.question}\n\n` +
    `EXPECTED ANSWER:\n${evalCase.expectedAnswer}\n\nEXPECTED BEHAVIOR:\n${evalCase.expectedBehavior}\n\n` +
    `RETRIEVED POLICY CONTEXT:\n${response.context}\n\nTOOL RESULTS:\n{${entries.join(', ')}}\n\n` +
    `ACTUAL ANSWER:\n${response.answer}\n\n${rubric}`;

  const message = await judgeClient.complete([
    { role: 'system', content: 'You are a strict evaluator of AI application responses.' },
    { role: 'user', content: prompt },
  ], [], judgeSchema);

  const result = new JudgeResult(JSON.parse(message.content));
  for (const metric of metrics) {
    assert.ok(
      Number.isInteger(result[metric]) && result[metric] >= 1 && result[metric] <= 5,
      `Invalid judge score: ${metric}`,
    );
  }
  return result;
}

async function evaluate(cases, supportService, judgeClient, log = console.log) {
  const rubric = await readFile(new URL('judge-rubric.txt', resources), 'utf8');
  const totals = Object.fromEntries(metrics.map(metric => [metric, 0]));
  const failures = [];

  for (const evalCase of cases) {
    log(`TEST: ${evalCase.id}\nQUESTION: ${evalCase.question}`);
    const response = await supportService.chat(evalCase.question);
    const checks = {
      'Response exists': Boolean(response.answer?.trim()),
      'Correct tool': evalCase.expectedTool == null
        ? response.toolsUsed.length === 0
        : response.toolsUsed.includes(evalCase.expectedTool),
      'Correct tool argument': evalCase.expectedTool == null ||
        response.toolArguments[evalCase.expectedTool] === evalCase.expectedToolArgument,
      'Expected source retrieved': evalCase.expectedSource == null ||
        response.retrievedDocuments.includes(evalCase.expectedSource),
    };

    const quality = await judge(judgeClient, rubric, evalCase, response);
    const passed = Object.values(checks).every(Boolean) && metrics.every(metric => quality[metric] >= 4);
    log(JSON.stringify({
      test: evalCase.id,
      question: evalCase.question,
      answer: response.answer,
      deterministic: checks,
      quality,
      final: passed ? 'PASS' : 'FAIL',
    }, null, 2));

    for (const metric of metrics) totals[metric] += quality[metric];
    if (!passed) failures.push(evalCase.id);
  }

  const averages = Object.fromEntries(metrics.map(metric => [metric, Math.round(totals[metric] / cases.length * 100) / 100]));
  log('FINAL EVALUATION REPORT', {
    total: cases.length,
    passed: cases.length - failures.length,
    failed: failures.length,
    averages,
  });
  assert.deepEqual(failures, [], `Failed Eval Cases: ${failures.join(', ')}`);
}

function fakeJudge(overrides = []) {
  let calls = 0;
  return {
    async complete() {
      const scores = Object.fromEntries(metrics.map(metric => [metric, 4]));
      const result = { ...scores, reason: 'Scripted offline score.', ...overrides[calls++] };
      return { content: JSON.stringify(result) };
    },
  };
}

const offline = process.argv.includes('--mock') || process.env.MOCK_EVAL === '1';
test(offline ? 'runGoldenDataset with mock embeddings, chat, and judge' : 'runGoldenDataset', async () => {
  const { supportService } = await createApplication(offline ? new FakeClient() : undefined);
  const cases = await loadCases();
  const judgeClient = offline ? fakeJudge() : new ChatClient();
  await evaluate(cases, supportService, judgeClient);
});

if (offline) {
  test('reports every failed case for a wrong tool argument or a single score below 4', async () => {
    const { supportService } = await createApplication(new FakeClient());
    const cases = await loadCases();
    const badArgument = {
      ...cases.find(item => item.id === 'tool-leave-balance-01'),
      id: 'bad-argument',
      expectedToolArgument: 'EMP-999',
    };
    const lowScore = { ...cases[0], id: 'low-score' };
    const judgeClient = fakeJudge([{}, { faithfulness: 3 }]);
    await assert.rejects(
      evaluate([badArgument, lowScore], supportService, judgeClient, () => {}),
      /Failed Eval Cases: bad-argument, low-score/,
    );
  });
}
