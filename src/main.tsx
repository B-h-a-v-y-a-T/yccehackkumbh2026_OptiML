import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './index.css';
import App from './App';
import { ThemeProvider } from './lib/theme';
import { CalmModeProvider } from './lib/calmMode';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <CalmModeProvider>
        <App />
      </CalmModeProvider>
    </ThemeProvider>
  </StrictMode>,
);
