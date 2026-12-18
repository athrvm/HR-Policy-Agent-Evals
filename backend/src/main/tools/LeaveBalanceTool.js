import { lookupAndRecord } from './lookupTool.js';

export const LEAVE_BALANCES = {
  'EMP-101': 'Employee EMP-101 has 4 unused annual leave days and 6 unused sick leave days remaining for the current year.',
  'EMP-102': 'Employee EMP-102 has 12 unused annual leave days and 2 unused sick leave days remaining for the current year.',
  'EMP-104': 'Employee EMP-104 has 8 unused annual leave days and 3 unused sick leave days remaining for the current year.',
};

export class LeaveBalanceTool {
  constructor(toolTracker) { this.toolTracker = toolTracker; }

  static description = 'Get the remaining unused annual and sick leave balance for an employee. ' +
    'Use this when the user asks for an employee leave balance or asks whether an employee can carry forward unused leave.';
  static argumentName = 'employeeId';
  static argumentDescription = 'Employee ID such as EMP-104';

  getLeaveBalance(employeeId) {
    return lookupAndRecord(
      this.toolTracker,
      'getLeaveBalance',
      employeeId,
      LEAVE_BALANCES,
      'Employee leave balance not found.',
    );
  }
}
