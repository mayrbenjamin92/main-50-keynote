import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// deck.css carries the theme tokens (:root custom properties), the reset and the chrome.
import '@/keynote/deck.css';
import { App } from '@/App';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found');

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
