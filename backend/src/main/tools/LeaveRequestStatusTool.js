import { lookupAndRecord } from './lookupTool.js';

export const LEAVE_REQUESTS = {
  'LRQ-301': 'Leave request LRQ-301 (EMP-101) status is PENDING manager approval. Requested for 5 annual leave days starting 12 January 2027.',
  'LRQ-302': 'Leave request LRQ-302 (EMP-102) status is APPROVED for 3 annual leave days.',
  'LRQ-303': 'Leave request LRQ-303 (EMP-104) status is REJECTED because planned annual leave requires at least 3 business days advance notice.',
};

export class LeaveRequestStatusTool {
  constructor(toolTracker) { this.toolTracker = toolTracker; }

  static description = 'Get the current approval status of a specific leave request. ' +
    'Use this when the user asks whether a leave request ID is pending, approved, or rejected.';
  static argumentName = 'requestId';
  static argumentDescription = 'Leave request ID such as LRQ-301';

  getLeaveRequestStatus(requestId) {
    return lookupAndRecord(
      this.toolTracker,
      'getLeaveRequestStatus',
      requestId,
      LEAVE_REQUESTS,
      'Leave request not found.',
    );
  }
}
