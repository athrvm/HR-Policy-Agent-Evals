import { lookupAndRecord } from './lookupTool.js';

export const EXPENSE_CLAIMS = {
  'EXP-201': 'Claim EXP-201 is APPROVED for a reimbursement amount of INR 3450.',
  'EXP-202': 'Claim EXP-202 (INR 12500) is PENDING Finance pre-approval. No reimbursement amount has been approved yet.',
  'EXP-203': 'Claim EXP-203 was REJECTED because a valid itemized receipt was not attached. Approved reimbursement amount is INR 0.',
};

export class ReimbursementAmountTool {
  constructor(toolTracker) { this.toolTracker = toolTracker; }

  static description = 'Get the approval status and reimbursement amount for an expense claim. ' +
    'Use this when the user asks how much will be reimbursed or when a specific expense claim will be reimbursed.';
  static argumentName = 'claimId';
  static argumentDescription = 'Expense claim ID such as EXP-201';

  getReimbursementAmount(claimId) {
    return lookupAndRecord(
      this.toolTracker,
      'getReimbursementAmount',
      claimId,
      EXPENSE_CLAIMS,
      'Expense claim information not found.',
    );
  }
}
