import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { ChatClient } from './infrastructure/ChatClient.js';
import { SimpleVectorStore } from './infrastructure/SimpleVectorStore.js';
import { ToolTracker } from './ToolTracker.js';
import { LeaveRequestStatusTool } from './tools/LeaveRequestStatusTool.js';
import { LeaveBalanceTool } from './tools/LeaveBalanceTool.js';
import { ReimbursementAmountTool } from './tools/ReimbursementAmountTool.js';
import { HrSupportService } from './HrSupportService.js';
import { HrSupportController } from './HrSupportController.js';
import { registerUiRoutes } from './UiApiRoutes.js';

export async function createApplication(client = new ChatClient()) {
  const tracker = new ToolTracker();
  const vectorStore = new SimpleVectorStore(client);
  const supportService = new HrSupportService(
    client,
    vectorStore,
    new LeaveRequestStatusTool(tracker),
    new LeaveBalanceTool(tracker),
    new ReimbursementAmountTool(tracker),
    tracker,
  );
  await supportService.loadKnowledgeBase();

  const app = express();
  app.enable('case sensitive routing');
  app.enable('strict routing');
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', process.env.CORS_ORIGIN ?? '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  const controller = new HrSupportController(supportService);
  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.post('/chat', (req, res) => controller.handle(req, res));
  registerUiRoutes(app, supportService);
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((error, req, res, next) => {
    console.error(error.message);
    if (res.headersSent) return next(error);
    res.status(500).json({ error: 'Request failed' });
  });

  const server = createServer(app);
  return { server, supportService, controller };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server } = await createApplication();
  const port = Number(process.env.PORT ?? 8080);
  server.listen(port, '127.0.0.1', () => console.log(`HR Policy Assistant listening on http://localhost:${port}`));
}
