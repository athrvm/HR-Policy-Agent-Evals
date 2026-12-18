import { useState } from 'react';

const SAMPLE_QUESTIONS = [
  { label: 'Policy RAG', text: 'How many days per week can full-time employees work remotely?' },
  { label: 'Leave Status', text: 'What is the status of leave request LRQ-301?' },
  { label: 'Combined Leave', text: 'Can EMP-104 carry forward unused leave, or does it expire?' },
  { label: 'Combined Expense', text: 'When will expense EXP-201 be reimbursed?' },
];

export default function ChatTab({ input, setInput }) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function sendQuestion(text) {
    const question = text.trim();
    if (!question || loading) return;

    setLoading(true);
    setError('');
    setInput('');

    try {
      const res = await fetch('/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: question }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
      setMessages(prev => [...prev, { id: Date.now(), question, data }]);
    } catch (err) {
      setError(err.message);
      setInput(question);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="stack">
      <div className="card">
        <div className="samples">
          <span className="muted">Try a query:</span>
          {SAMPLE_QUESTIONS.map(item => (
            <button
              key={item.label}
              type="button"
              className="chip-btn"
              onClick={() => sendQuestion(item.text)}
              disabled={loading}
            >
              {item.label}
            </button>
          ))}
        </div>

        <form
          className="chat-form"
          onSubmit={e => {
            e.preventDefault();
            sendQuestion(input);
          }}
        >
          <input
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Ask an HR policy question or look up EMP-104, LRQ-301, EXP-201..."
            disabled={loading}
          />
          <button type="submit" className="primary-btn" disabled={loading || !input.trim()}>
            {loading ? 'Thinking...' : 'Ask'}
          </button>
        </form>

        {error && <p className="error-box">{error}</p>}
      </div>

      {messages.length === 0 ? (
        <div className="card empty-state">
          <p>No queries yet. Ask a question above or pick one of the sample queries.</p>
          <p className="muted">Each response shows the answer along with retrieved policy docs, tool calls, and raw JSON from <code>POST /chat</code>.</p>
        </div>
      ) : (
        <div className="stack">
          {[...messages].reverse().map(({ id, question, data }) => (
            <div key={id} className="card trace-card">
              <div className="question-row">
                <span className="badge badge-user">You</span>
                <strong>{question}</strong>
              </div>

              <div className="answer-box">{data.answer}</div>

              <div className="meta-grid">
                <div>
                  <div className="meta-label">Retrieved Policies (RAG)</div>
                  {data.retrievedDocuments?.length ? (
                    <div className="pill-list">
                      {data.retrievedDocuments.map(doc => (
                        <span key={doc} className="badge badge-rag">{doc}</span>
                      ))}
                    </div>
                  ) : (
                    <span className="muted">None</span>
                  )}
                </div>

                <div>
                  <div className="meta-label">Tools Called</div>
                  {data.toolsUsed?.length ? (
                    <div className="pill-list">
                      {data.toolsUsed.map(tool => (
                        <span key={tool} className="badge badge-tool">
                          {tool}({data.toolArguments?.[tool] ?? ''})
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="muted">None</span>
                  )}
                </div>
              </div>

              {data.toolsUsed?.length > 0 && (
                <div className="tool-results">
                  <div className="meta-label">Tool Output</div>
                  {Object.entries(data.toolResults || {}).map(([tool, result]) => (
                    <div key={tool} className="code-line">
                      <strong>{tool}:</strong> {result}
                    </div>
                  ))}
                </div>
              )}

              <div className="details-row">
                {data.context && (
                  <details>
                    <summary>Policy Context Sent to Model</summary>
                    <pre className="pre-box">{data.context.trim()}</pre>
                  </details>
                )}
                <details>
                  <summary>Raw JSON Response (POST /chat)</summary>
                  <pre className="pre-box">{JSON.stringify(data, null, 2)}</pre>
                </details>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
