import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { practiceRun } from './phase2/apiRequest'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {practiceRun && (
      <aside className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">
        <strong>Practice mode</strong> · No real door will open. Use a test account for this session.
      </aside>
    )}
    <App />
  </React.StrictMode>,
)
