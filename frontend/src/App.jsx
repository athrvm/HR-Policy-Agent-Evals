import { useEffect, useState } from 'react';
import ChatTab from './ChatTab.jsx';
import EvalTab from './EvalTab.jsx';
import KnowledgeTab from './KnowledgeTab.jsx';

const TABS = [
  ['chat', 'Chat & Trace'],
  ['eval', 'Eval & Tests'],
  ['knowledge', 'Knowledge & Seed Data'],
];

export default function App() {
  const [tab, setTab] = useState('chat');
  const [chatInput, setChatInput] = useState('');
  const [healthy, setHealthy] = useState(null);
  const [overview, setOverview] = useState(null);

  useEffect(() => {
    fetch('/health')
      .then(res => setHealthy(res.ok))
      .catch(() => setHealthy(false));

    fetch('/api/overview')
      .then(res => (res.ok ? res.json() : null))
      .then(data => setOverview(data))
      .catch(() => {});
  }, []);

  function askInChat(question) {
    setChatInput(question);
    setTab('chat');
  }

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>HR Policy Assistant</h1>
          <p className="muted">RAG policy retrieval, Gemini tool calling, and automated evaluation</p>
        </div>
        <span className={`badge ${healthy ? 'badge-pass' : 'badge-fail'}`}>
          {healthy === null ? 'Checking server...' : healthy ? 'Server Online (/health)' : 'Server Offline'}
        </span>
      </header>

      <nav className="tabs">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`tab-btn ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'chat' && <ChatTab input={chatInput} setInput={setChatInput} />}
      {tab === 'eval' && <EvalTab goldenCases={overview?.goldenCases ?? []} />}
      {tab === 'knowledge' && <KnowledgeTab overview={overview} onAsk={askInChat} />}
    </div>
  );
}
