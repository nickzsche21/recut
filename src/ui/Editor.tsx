import { useState } from 'react';
import { useStore } from '../lib/store';
import { DiagnosticsBanner } from './Diagnostics';
import ExportDialog from './ExportDialog';
import { IconBack, IconDownload, IconRedo, IconUndo } from './Icons';
import Inspector from './Inspector';
import Preview from './Preview';
import Timeline from './Timeline';

export default function Editor() {
  const project = useStore((s) => s.project);
  const patch = useStore((s) => s.patch);
  const discard = useStore((s) => s.discard);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const canUndo = useStore((s) => s.history.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const [exporting, setExporting] = useState(false);

  return (
    <div className="h-full flex flex-col">
      <header className="flex items-center gap-2 px-3 h-14 border-b border-ink-800 shrink-0">
        <button
          type="button"
          onClick={() => useStore.setState({ screen: 'record' })}
          className="btn btn-ghost py-2"
          title="Back to the recorder"
        >
          <IconBack size={14} />
          Record
        </button>

        <input
          value={project.name}
          onChange={(e) => patch({ name: e.target.value }, false)}
          className="bg-transparent text-sm font-medium text-ink-100 outline-none px-2 py-1 rounded-lg hover:bg-ink-850 focus:bg-ink-850 min-w-0 flex-1 max-w-xs"
          aria-label="Project name"
        />

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            className="p-2 rounded-lg text-ink-400 hover:text-ink-100 hover:bg-ink-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
            title="Undo (⌘Z)"
          >
            <IconUndo size={15} />
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!canRedo}
            className="p-2 rounded-lg text-ink-400 hover:text-ink-100 hover:bg-ink-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
            title="Redo (⇧⌘Z)"
          >
            <IconRedo size={15} />
          </button>

          <button
            type="button"
            onClick={() => {
              if (confirm('Discard this recording? It will be removed from this browser.')) discard();
            }}
            className="btn btn-ghost py-2 text-ink-400"
          >
            Discard
          </button>

          <button type="button" onClick={() => setExporting(true)} className="btn btn-rec py-2 px-4">
            <IconDownload size={14} />
            Export
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 flex flex-col">
          <DiagnosticsBanner />
          <Preview />
          <Timeline />
        </div>
        <Inspector />
      </div>

      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
    </div>
  );
}
