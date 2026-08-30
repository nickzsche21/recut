import { useEffect } from 'react';
import { useStore } from './lib/store';
import Editor from './ui/Editor';
import Recorder from './ui/Recorder';

export default function App() {
  const screen = useStore((s) => s.screen);
  const recording = useStore((s) => s.recording);
  const toast = useStore((s) => s.toast);

  // Guard against losing a take to an accidental reload while editing.
  useEffect(() => {
    if (!recording) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [recording]);

  return (
    <div className="h-full">
      {screen === 'edit' && recording ? <Editor /> : <Recorder />}

      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-xl text-[13px] rise shadow-xl ${
            toast.kind === 'err'
              ? 'bg-rec-500 text-white'
              : 'bg-ink-800 border border-ink-700 text-ink-100'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
