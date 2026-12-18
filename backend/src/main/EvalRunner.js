import { readFile } from 'node:fs/promises';
import { ChatClient } from './infrastructure/ChatClient.js';
import { SimpleVectorStore } from './infrastructure/SimpleVectorStore.js';
import { ToolTracker } from './ToolTracker.js';
import { LeaveRequestStatusTool } from './tools/LeaveRequestStatusTool.js';
import { LeaveBalanceTool } from './tools/LeaveBalanceTool.js';
import { ReimbursementAmountTool } from './tools/ReimbursementAmountTool.js';
import { HrSupportService, resources } from './HrSupportService.js';
import { EvalCase } from './models/EvalCase.js';
import { JudgeResult } from './models/JudgeResult.js';
import { FakeClient } from '../test/FakeClient.js';

export const EVAL_METRICS = ['relevance', 'correctness', 'faithfulness', 'helpfulness', 'hallucinationFree'];

const scoreSchema = { type: 'integer', minimum: 1, maximum: 5 };
const judgeSchema = {
  type: 'object',
  properties: {
    ...Object.fromEntries(EVAL_METRICS.map(metric => [metric, scoreSchema])),
    reason: { type: 'string' },
  },
  required: [...EVAL_METRICS, 'reason'],
  additionalProperties: false,
};

/** Load the golden evaluation dataset cases. */
export async function loadGoldenCases() {
  const json = await readFile(new URL('golden-dataset.json', resources), 'utf8');
  return JSON.parse(json).map(data => new EvalCase(data));
}

async function createMockSupportService() {
  const client = new FakeClient();
  const tracker = new ToolTracker();
  const vectorStore = new SimpleVectorStore(client);
  const service = new HrSupportService(
    client,
    vectorStore,
    new LeaveRequestStatusTool(tracker),
    new LeaveBalanceTool(tracker),
    new ReimbursementAmountTool(tracker),
    tracker,
  );
  await service.loadKnowledgeBase();
  return service;
}

function createFakeJudge() {
  return {
    async complete() {
      const scores = Object.fromEntries(EVAL_METRICS.map(metric => [metric, 4]));
      return { content: JSON.stringify({ ...scores, reason: 'Scripted offline score.' }) };
    },
  };
}

async function scoreCase(judgeClient, rubric, evalCase, response) {
  const entries = Object.entries(response.toolResults).map(([tool, result]) => `${tool}=${result}`);
  const prompt = `Evaluate the AI answer below.\n\nUSER QUESTION:\n${evalCase.question}\n\n` +
    `EXPECTED ANSWER:\n${evalCase.expectedAnswer}\n\nEXPECTED BEHAVIOR:\n${evalCase.expectedBehavior}\n\n` +
    `RETRIEVED POLICY CONTEXT:\n${response.context}\n\nTOOL RESULTS:\n{${entries.join(', ')}}\n\n` +
    `ACTUAL ANSWER:\n${response.answer}\n\n${rubric}`;

  const message = await judgeClient.complete([
    { role: 'system', content: 'You are a strict evaluator of AI application responses.' },
    { role: 'user', content: prompt },
  ], [], judgeSchema);

  return new JudgeResult(JSON.parse(message.content));
}

/** Run the golden dataset evaluation in either 'mock' or 'live' mode and return structured results. */
export async function runEvaluation({ mode = 'mock', liveSupportService } = {}) {
  const offline = mode !== 'live';
  const supportService = offline ? await createMockSupportService() : liveSupportService;
  const judgeClient = offline ? createFakeJudge() : new ChatClient();
  const [cases, rubric] = await Promise.all([
    loadGoldenCases(),
    readFile(new URL('judge-rubric.txt', resources), 'utf8'),
  ]);

  const totals = Object.fromEntries(EVAL_METRICS.map(metric => [metric, 0]));
  const results = [];

  for (const evalCase of cases) {
    const response = await supportService.chat(evalCase.question);
    const deterministic = {
      responseExists: Boolean(response.answer?.trim()),
      correctTool: evalCase.expectedTool == null
        ? response.toolsUsed.length === 0
        : response.toolsUsed.includes(evalCase.expectedTool),
      correctToolArgument: evalCase.expectedTool == null ||
        response.toolArguments[evalCase.expectedTool] === evalCase.expectedToolArgument,
      expectedSourceRetrieved: evalCase.expectedSource == null ||
        response.retrievedDocuments.includes(evalCase.expectedSource),
    };

    const quality = await scoreCase(judgeClient, rubric, evalCase, response);
    const passed = Object.values(deterministic).every(Boolean) && EVAL_METRICS.every(metric => quality[metric] >= 4);

    for (const metric of EVAL_METRICS) totals[metric] += quality[metric];
    results.push({
      id: evalCase.id,
      question: evalCase.question,
      expectedAnswer: evalCase.expectedAnswer,
      expectedTool: evalCase.expectedTool,
      expectedToolArgument: evalCase.expectedToolArgument,
      expectedSource: evalCase.expectedSource,
      answer: response.answer,
      retrievedDocuments: response.retrievedDocuments,
      toolsUsed: response.toolsUsed,
      toolArguments: response.toolArguments,
      toolResults: response.toolResults,
      deterministic,
      quality,
      passed,
    });
  }

  const passedCount = results.filter(item => item.passed).length;
  const averages = Object.fromEntries(
    EVAL_METRICS.map(metric => [metric, Math.round((totals[metric] / cases.length) * 100) / 100]),
  );

  return {
    mode: offline ? 'mock' : 'live',
    total: cases.length,
    passed: passedCount,
    failed: cases.length - passedCount,
    allPassed: passedCount === cases.length,
    averages,
    results,
  };
}
