import { useState } from 'react';

const METRICS = [
  ['relevance', 'Relevance'],
  ['correctness', 'Correctness'],
  ['faithfulness', 'Faithfulness'],
  ['helpfulness', 'Helpfulness'],
  ['hallucinationFree', 'Hallucination-Free'],
];

const CHECK_LABELS = [
  ['responseExists', 'Response exists'],
  ['correctTool', 'Correct tool'],
  ['correctToolArgument', 'Correct argument'],
  ['expectedSourceRetrieved', 'Expected policy'],
];

export default function EvalTab({ goldenCases }) {
  const [evalReport, setEvalReport] = useState(null);
  const [testReport, setTestReport] = useState(null);
  const [busyAction, setBusyAction] = useState('');
  const [error, setError] = useState('');

  async function runTests() {
    setBusyAction('tests');
    setError('');
    try {
      const res = await fetch('/api/tests', { method: 'POST' });
      const data = await res.json();
      setTestReport(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAction('');
    }
  }

  async function runEval(mode) {
    setBusyAction(mode);
    setError('');
    try {
      const res = await fetch('/api/eval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Evaluation failed (${res.status})`);
      setEvalReport(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyAction('');
    }
  }

  const busy = Boolean(busyAction);
  const rows = evalReport?.results ?? goldenCases;

  return (
    <div className="stack">
      <div className="card toolbar">
        <div>
          <strong>Terminal Suites</strong>
          <p className="muted">Run unit tests or the 9-case golden dataset evaluation directly from the UI.</p>
        </div>
        <div className="btn-group">
          <button type="button" className="secondary-btn" onClick={runTests} disabled={busy}>
            {busyAction === 'tests' ? 'Running Tests...' : 'Run Unit Tests (npm test)'}
          </button>
          <button type="button" className="secondary-btn" onClick={() => runEval('mock')} disabled={busy}>
            {busyAction === 'mock' ? 'Running Mock Eval...' : 'Run Mock Eval'}
          </button>
          <button type="button" className="primary-btn" onClick={() => runEval('live')} disabled={busy}>
            {busyAction === 'live' ? 'Running Live Eval...' : 'Run Live Gemini Eval'}
          </button>
        </div>
      </div>

      {error && <div className="card error-box">{error}</div>}

      {testReport && (
        <div className="card">
          <div className="row-between">
            <strong>Unit & HTTP Tests (`npm test`)</strong>
            <span className={`badge ${testReport.passed ? 'badge-pass' : 'badge-fail'}`}>
              {testReport.passed ? 'PASS' : `FAIL (exit ${testReport.exitCode})`}
            </span>
          </div>
          <pre className="pre-box">{testReport.output}</pre>
        </div>
      )}

      {evalReport && (
        <div className="card">
          <div className="row-between">
            <strong>
              Golden Dataset Report ({evalReport.mode === 'live' ? 'Live Gemini' : 'Mock Offline'})
            </strong>
            <span className={`badge ${evalReport.allPassed ? 'badge-pass' : 'badge-fail'}`}>
              {evalReport.passed}/{evalReport.total} Passed
            </span>
          </div>
          <div className="avg-grid">
            {METRICS.map(([key, label]) => (
              <div key={key} className="avg-item">
                <div className="muted">{label}</div>
                <div className="avg-score">{evalReport.averages[key]} / 5</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="stack">
        {rows.map(item => (
          <div key={item.id} className="card">
            <div className="row-between">
              <div>
                <span className="case-id">{item.id}</span>
                <strong>{item.question}</strong>
              </div>
              {typeof item.passed === 'boolean' && (
                <span className={`badge ${item.passed ? 'badge-pass' : 'badge-fail'}`}>
                  {item.passed ? 'PASS' : 'FAIL'}
                </span>
              )}
            </div>

            {item.deterministic ? (
              <div className="eval-details">
                <div className="pill-list">
                  {CHECK_LABELS.map(([key, label]) => (
                    <span key={key} className={`badge ${item.deterministic[key] ? 'badge-pass' : 'badge-fail'}`}>
                      {item.deterministic[key] ? '✓' : '✗'} {label}
                    </span>
                  ))}
                </div>

                <div className="pill-list">
                  {METRICS.map(([key, label]) => (
                    <span key={key} className="badge badge-metric">
                      {label}: {item.quality[key]}/5
                    </span>
                  ))}
                </div>

                <p className="muted"><strong>Judge:</strong> {item.quality.reason}</p>
                <div className="answer-box">{item.answer}</div>
              </div>
            ) : (
              <div className="muted case-meta">
                Expected tool: <code>{item.expectedTool ?? 'none'}</code>
                {item.expectedToolArgument ? <> ({item.expectedToolArgument})</> : null}
                {' · '}
                Expected policy: <code>{item.expectedSource ?? 'none'}</code>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
