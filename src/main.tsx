import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { useStore } from './lib/store';

if (import.meta.env.DEV) {
  // Handy for driving the editor from the console without a real capture.
  const w = window as unknown as { __recut: typeof useStore; __fixture: () => Promise<void> };
  w.__recut = useStore;
  w.__fixture = async () => {
    const [{ makeSyntheticTake }, { analyzeRecording }] = await Promise.all([
      import('./lib/devFixture'),
      import('./lib/analyze'),
    ]);
    const rec = await makeSyntheticTake({ hard: true, width: 1920, height: 1080 });
    const a = await analyzeRecording(rec.blob, () => {});
    useStore.getState().loadRecording({ ...rec, ...a });
  };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
