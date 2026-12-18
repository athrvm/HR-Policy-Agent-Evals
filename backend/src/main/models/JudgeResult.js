export class JudgeResult {
  /** @param {{ relevance: number, correctness: number, faithfulness: number, helpfulness: number, hallucinationFree: number, reason: string }} fields */
  constructor({ relevance, correctness, faithfulness, helpfulness, hallucinationFree, reason }) {
    Object.assign(this, { relevance, correctness, faithfulness, helpfulness, hallucinationFree, reason });
  }
}
