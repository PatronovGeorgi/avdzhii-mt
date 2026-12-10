import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { PrivacyPage, TermsPage } from './pages/PublicPages.tsx';
import './index.css';

const path = window.location.pathname;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {path === '/privacy' ? (
      <PrivacyPage />
    ) : path === '/terms' ? (
      <TermsPage />
    ) : (
      <App />
    )}
  </StrictMode>
);
