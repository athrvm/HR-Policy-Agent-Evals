export class AgentResponse {
  /** @param {{ answer: string, retrievedDocuments: string[], toolsUsed: string[], toolArguments: Record<string, string>, toolResults: Record<string, string>, context: string }} fields */
  constructor({ answer, retrievedDocuments, toolsUsed, toolArguments, toolResults, context }) {
    Object.assign(this, { answer, retrievedDocuments, toolsUsed, toolArguments, toolResults, context });
  }
}
