import assert from 'node:assert/strict';
import { ChatClient } from '../main/infrastructure/ChatClient.js';

// Stub only model network calls so vector search, tools, and AsyncLocalStorage traces run for real.
export class FakeClient extends ChatClient {
  constructor() {
    super({ apiKey: 'offline-test' });
    this.requests = [];
  }

  async embed(texts) {
    return texts.map(text => {
      if (/\b(?:expense|reimburs|claim)/i.test(text)) return [0, 1, 0];
      if (/\b(?:remote|hybrid|telecommut)/i.test(text)) return [0, 0, 1];
      if (/\b(?:leave|carry forward|sick)/i.test(text)) return [1, 0, 0];
      return [1, 0, 0];
    });
  }

  async complete(messages, tools) {
    this.requests.push(structuredClone(messages));
    const question = messages.find(message => message.role === 'user').content;
    const result = messages.filter(message => message.role === 'tool').map(message => message.content).join(' ');
    const entityId = question.match(/\b(?:lrq|emp|exp)-\d+\b/i)?.[0];

    if (entityId && !result) {
      assert.equal(tools.length, 3);
      let name = 'getLeaveRequestStatus';
      let argKey = 'requestId';
      if (/^emp-/i.test(entityId)) {
        name = 'getLeaveBalance';
        argKey = 'employeeId';
      } else if (/^exp-/i.test(entityId)) {
        name = 'getReimbursementAmount';
        argKey = 'claimId';
      }
      return {
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: 'call_1',
          type: 'function',
          function: { name, arguments: JSON.stringify({ [argKey]: entityId }) },
        }],
      };
    }

    const context = messages[0].content.split('POLICY CONTEXT:\n').at(-1).trim();
    const policy = context.replace(/^SOURCE: [^\n]+\n/, '');
    let answer = result || policy;
    if (/3 unused annual leave days/i.test(question)) {
      answer = `Up to 5 unused annual leave days carry forward, while unused sick leave expires. ${policy}`;
    } else if (result && /carry forward|expire|reimbursed/i.test(question)) {
      answer = `${result} ${policy}`;
    }
    return { role: 'assistant', content: answer };
  }
}
