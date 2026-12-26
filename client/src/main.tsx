import '@fontsource/mukta/latin-400.css';
import '@fontsource/mukta/latin-500.css';
import '@fontsource/mukta/latin-600.css';
import '@fontsource/mukta/devanagari-400.css';
import '@fontsource/mukta/devanagari-500.css';
import '@fontsource/mukta/devanagari-600.css';
import './styles.css';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { CrashScreen } from './components/CrashScreen.tsx';
import { ApiError } from './lib/api.ts';

const queries: QueryClient = new QueryClient({
  // When a login runs out, any page falls back to the login screen.
  queryCache: new QueryCache({
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) queries.setQueryData(['me'], null);
    },
  }),
  defaultOptions: {
    // Our server is on the same Wi-Fi or the same laptop, so having no internet changes nothing.
    mutations: { networkMode: 'always' },
    queries: {
      networkMode: 'always',
      retry: (tries, error) =>
        tries < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queries}>
      <BrowserRouter>
        <CrashScreen>
          <App />
        </CrashScreen>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
