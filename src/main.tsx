import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ThemeProvider } from './context/ThemeContext';
import { finishRestore } from './services/backupService';
import { isTauriRuntime } from './services/tmService';
import './index.css';

const App = lazy(() => import('./App'));
// Opened as its own window; the editor and its data never load there
const PreviewApp = lazy(() =>
  import('./components/preview/PreviewApp').then((m) => ({ default: m.PreviewApp }))
);

const isPreview =
  new URLSearchParams(window.location.search).get('view') === 'preview';

const render = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Suspense fallback={null}>
        {isPreview ? (
          <PreviewApp />
        ) : (
          <ThemeProvider>
            <App />
          </ThemeProvider>
        )}
      </Suspense>
    </ErrorBoundary>
  </StrictMode>
);

if (isTauriRuntime() && !isPreview) void finishRestore().then(render);
else render();
