export class EvalCase {
  /** @param {{ id: string, question: string, expectedAnswer: string, expectedBehavior: string, expectedTool: string | null, expectedToolArgument: string | null, expectedSource: string | null }} fields */
  constructor({ id, question, expectedAnswer, expectedBehavior, expectedTool, expectedToolArgument, expectedSource }) {
    Object.assign(this, { id, question, expectedAnswer, expectedBehavior, expectedTool, expectedToolArgument, expectedSource });
  }
}
