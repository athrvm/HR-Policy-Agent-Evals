import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { resources } from './HrSupportService.js';
import { LEAVE_BALANCES } from './tools/LeaveBalanceTool.js';
import { LEAVE_REQUESTS } from './tools/LeaveRequestStatusTool.js';
import { EXPENSE_CLAIMS } from './tools/ReimbursementAmountTool.js';
import { loadGoldenCases, runEvaluation } from './EvalRunner.js';

const execFileAsync = promisify(execFile);
const uiDistDir = fileURLToPath(new URL('../../ui/dist', import.meta.url));
const projectRoot = fileURLToPath(new URL('../..', import.meta.url));

async function loadPolicies() {
  const directory = new URL('knowledge/', resources);
  const names = (await readdir(directory)).filter(name => name.endsWith('.txt')).sort();
  return Promise.all(names.map(async name => ({
    name,
    content: await readFile(new URL(name, directory), 'utf8'),
  })));
}

async function runUnitTests() {
  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      ['--test', 'src/test/HrAssistantApplicationTests.js', 'src/test/GeminiClientTests.js'],
      { cwd: projectRoot, timeout: 30000 },
    );
    return { passed: true, exitCode: 0, output: [stdout, stderr].filter(Boolean).join('\n').trim() };
  } catch (error) {
    return {
      passed: false,
      exitCode: typeof error.code === 'number' ? error.code : 1,
      output: [error.stdout, error.stderr, error.message].filter(Boolean).join('\n').trim(),
    };
  }
}

/** Register read-only overview, eval, test, and built UI static routes without affecting /health or /chat. */
export function registerUiRoutes(app, supportService) {
  app.get('/api/overview', async (req, res, next) => {
    try {
      const [policies, goldenCases] = await Promise.all([loadPolicies(), loadGoldenCases()]);
      const tools = Object.entries(supportService.registry).map(([name, tool]) => ({
        name,
        description: tool.description,
        argumentName: tool.argumentName,
        argumentDescription: tool.argumentDescription,
      }));
      res.json({
        policies,
        tools,
        seedRecords: {
          leaveRequests: LEAVE_REQUESTS,
          leaveBalances: LEAVE_BALANCES,
          expenseClaims: EXPENSE_CLAIMS,
        },
        goldenCases,
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/eval', express.json(), async (req, res) => {
    const mode = req.body?.mode === 'live' ? 'live' : 'mock';
    try {
      res.json(await runEvaluation({ mode, liveSupportService: supportService }));
    } catch (error) {
      console.error(error.message);
      res.status(502).json({ error: error.message || 'Evaluation failed' });
    }
  });

  app.post('/api/tests', async (req, res) => {
    res.json(await runUnitTests());
  });

  if (existsSync(uiDistDir)) {
    app.use(express.static(uiDistDir));
  }
}
