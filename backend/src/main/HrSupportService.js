import { readFile, readdir } from 'node:fs/promises';
import { AgentResponse } from './models/AgentResponse.js';

export const resources = new URL('./resources/', import.meta.url);

export class HrSupportService {
  constructor(chatClient, vectorStore, leaveRequestStatusTool, leaveBalanceTool, reimbursementAmountTool, toolTracker) {
    Object.assign(this, { chatClient, vectorStore, toolTracker });
    this.registry = {};
    for (const [tool, name] of [
      [leaveRequestStatusTool, 'getLeaveRequestStatus'],
      [leaveBalanceTool, 'getLeaveBalance'],
      [reimbursementAmountTool, 'getReimbursementAmount'],
    ]) {
      this.registry[name] = {
        description: tool.constructor.description,
        argumentName: tool.constructor.argumentName,
        argumentDescription: tool.constructor.argumentDescription,
        execute: id => tool[name](id),
      };
    }
  }

  async loadKnowledgeBase() {
    const directory = new URL('knowledge/', resources);
    const names = (await readdir(directory)).filter(name => name.endsWith('.txt')).sort();
    const documents = [];
    for (const source of names) {
      const text = await readFile(new URL(source, directory), 'utf8');
      documents.push({ text, metadata: { source } });
    }
    await this.vectorStore.add(documents);
    this.systemPrompt = await readFile(new URL('system-prompt.txt', resources), 'utf8');
    console.log(`HR knowledge base loaded: ${documents.length} documents`);
  }

  chat(question) {
    return this.toolTracker.run(async () => {
      this.toolTracker.clear();

      const documents = await this.vectorStore.similaritySearch(question, 1);
      const retrievedDocuments = documents.map(doc => doc.metadata.source);
      const context = documents.map(doc => `SOURCE: ${doc.metadata.source}\n${doc.text}\n\n`).join('');
      const systemPrompt = this.systemPrompt + context;

      const answer = await this.chatClient.chat(systemPrompt, question, this.registry);
      return new AgentResponse({
        answer,
        retrievedDocuments,
        toolsUsed: this.toolTracker.getToolsUsed(),
        toolArguments: this.toolTracker.getToolArguments(),
        toolResults: this.toolTracker.getToolResults(),
        context,
      });
    });
  }
}
