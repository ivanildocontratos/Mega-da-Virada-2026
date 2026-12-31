import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ensureSupabaseInitialized } from './lib/supabase';

const rootEl = document.getElementById('root')!;
void ensureSupabaseInitialized().finally(() => {
  createRoot(rootEl).render(<App />);
});
