import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import App from './App';
import { AuthProvider } from './auth/AuthProvider';
import { I18nProvider } from './i18n/I18n';
import { PromptProvider, ToastProvider } from './components/ui';
import { supabaseConfigured } from './lib/supabase';

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 } } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {!supabaseConfigured && (
      <div className="bg-red-700 px-4 py-2 text-center text-sm text-white">Supabase is not configured. Copy .env.example to .env.local and set VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.</div>
    )}
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <ToastProvider>
          <PromptProvider>
            <AuthProvider><App /></AuthProvider>
          </PromptProvider>
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
);
