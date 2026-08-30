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
    const { makeSyntheticTake } = await import('./lib/devFixture');
    useStore.getState().loadRecording(await makeSyntheticTake());
  };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
