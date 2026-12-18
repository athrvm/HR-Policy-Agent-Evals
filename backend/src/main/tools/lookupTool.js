/** Normalize an entity ID, resolve its record, and record the tool trace for the active request. */
export function lookupAndRecord(toolTracker, toolName, rawId, records, notFoundMessage) {
  const normalizedId = rawId.trim().toUpperCase();
  const result = Object.hasOwn(records, normalizedId) ? records[normalizedId] : notFoundMessage;
  toolTracker.record(toolName, normalizedId, result);
  return result;
}
