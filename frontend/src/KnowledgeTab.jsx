export default function KnowledgeTab({ overview, onAsk }) {
  if (!overview) {
    return <div className="card muted">Loading knowledge base and seeded records...</div>;
  }

  const recordGroups = [
    {
      title: 'Leave Balances (getLeaveBalance)',
      items: Object.entries(overview.seedRecords.leaveBalances),
      makePrompt: id => `Can ${id} carry forward unused leave, or does it expire?`,
    },
    {
      title: 'Leave Requests (getLeaveRequestStatus)',
      items: Object.entries(overview.seedRecords.leaveRequests),
      makePrompt: id => `What is the status of leave request ${id}?`,
    },
    {
      title: 'Expense Claims (getReimbursementAmount)',
      items: Object.entries(overview.seedRecords.expenseClaims),
      makePrompt: id => `When will expense ${id} be reimbursed?`,
    },
  ];

  return (
    <div className="stack">
      <div className="card">
        <h3>HR Policy Documents ({overview.policies.length})</h3>
        <p className="muted">Embedded into SimpleVectorStore on startup for top-1 RAG retrieval.</p>
        <div className="stack">
          {overview.policies.map(policy => (
            <div key={policy.name} className="policy-block">
              <div className="meta-label">{policy.name}</div>
              <pre className="pre-box">{policy.content.trim()}</pre>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <h3>Seeded Mock Records & Tools</h3>
        <p className="muted">Click any ID to prefill a question in the Chat tab.</p>
        <div className="stack">
          {recordGroups.map(group => (
            <div key={group.title} className="policy-block">
              <div className="meta-label">{group.title}</div>
              <div className="record-list">
                {group.items.map(([id, description]) => (
                  <div key={id} className="record-row">
                    <div>
                      <code>{id}</code> — <span>{description}</span>
                    </div>
                    <button type="button" className="chip-btn" onClick={() => onAsk(group.makePrompt(id))}>
                      Ask in Chat
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
