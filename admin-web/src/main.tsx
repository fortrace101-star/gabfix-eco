import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/tokens.css';
import './styles.css';
import './styles/theme.css';
import './styles/forms.css';

const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicy'));
const isPrivacyRoute = ['/privacy-policy', '/privacy-policy/'].includes(
  window.location.pathname,
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isPrivacyRoute ? (
      <Suspense fallback={null}>
        <PrivacyPolicyPage />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
