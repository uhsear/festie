import { useRef } from 'react';
import Textarea from '../ui/Textarea';
import { LINEUP_SAMPLE_CSV } from '@festie/shared/utils/lineupImport';
import { downloadText, primaryButton, secondaryButton } from './lineupImportShared';
import { PANEL_CLASS } from './adminStyles';

const linkButton =
  'min-h-11 rounded text-sm text-accent-aqua underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-aqua';

/** A new message can start below the edge of the screen, with the button in view. */
const showWhole = (message: HTMLElement | null) => {
  message?.scrollIntoView?.({ block: 'nearest' });
};

interface LineupImportSourceProps {
  text: string;
  onTextChange: (value: string) => void;
  onChooseFile: (file: File | undefined) => void;
  /** Why the last chosen file was not added, and what to do. Empty when nothing is wrong. */
  fileProblem: string;
  onExport: () => void;
  onNext: () => void;
  onCheckList: () => void;
  /** A server check is running: the buttons wait so a second click cannot start a second preview. */
  loading?: boolean;
  /** An organizer reads the plain-language wording (plan-v3 5.8). */
  organizer?: boolean;
}

export default function LineupImportSource({
  text,
  onTextChange,
  onChooseFile,
  fileProblem,
  onExport,
  onNext,
  onCheckList,
  loading = false,
  organizer = false,
}: LineupImportSourceProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  return (
  <div className="space-y-4">
    <label className="block text-sm text-text-primary">
      {organizer ? 'Upload your spreadsheet, or paste a list of names, one per line.' : 'Paste cells from Google Sheets or Excel, or paste CSV'}
      <Textarea
        value={text}
        onChange={(e) => onTextChange(e.target.value)}
        rows={8}
        className="mt-2 font-mono md:text-sm"
      />
    </label>
    <div className="flex flex-wrap items-center gap-3">
      <input
        ref={fileInput}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
        className="hidden"
        aria-label="Lineup file"
        onChange={(e) => {
          onChooseFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        className={secondaryButton}
        aria-describedby={fileProblem ? 'lineup-file-problem' : undefined}
        onClick={() => fileInput.current?.click()}
      >
        Choose file
      </button>
      {fileProblem && (
        <p ref={showWhole} id="lineup-file-problem" role="alert" className="w-full text-sm text-text-danger">
          {fileProblem}
        </p>
      )}
      <button
        type="button"
        className={linkButton}
        onClick={() => downloadText('festie-lineup-sample.csv', LINEUP_SAMPLE_CSV)}
      >
        Download sample CSV
      </button>
      <button type="button" className={linkButton} onClick={onExport}>
        Export lineup CSV
      </button>
      <span className="text-sm text-text-muted">Up to 500 rows and 200 KB.</span>
    </div>
    <details className={`${PANEL_CLASS} p-4 text-sm text-text-muted`}>
    <summary className="cursor-pointer text-text-primary -my-3 py-3">How the import treats your file</summary>
    <ul className="mt-2 space-y-1 list-disc list-inside">
      <li>Export, fill in stages and times in a sheet, then import. The preview shows every change before you save.</li>
      <li>The export also lists announced acts that have no set yet, with no stage or times. Fill those in, or delete rows you are not ready to place. A new set keeps the act&apos;s poster name.</li>
      <li>A column you don&apos;t map is left alone. An empty cell in a mapped column clears that value, so an empty time becomes TBA.</li>
      <li>Imports never delete sets.</li>
      <li>Sets that start after midnight and before 6 AM belong to the night before. Put a 1 AM Saturday set on Friday.</li>
      <li>Write a B2B set as &apos;Kai b2b Mira&apos;. Each artist gets their own link.</li>
      <li>
        No day, stage or time? Those rows join the announced lineup. Paste one name per line and choose
        &quot;Check as a list of names&quot;.
      </li>
    </ul>
    </details>
    <div className="flex flex-wrap gap-3">
      <button type="button" className={primaryButton} disabled={loading} onClick={onNext}>
        Next: match columns
      </button>
      <button type="button" className={secondaryButton} disabled={loading} onClick={onCheckList}>
        {loading ? 'Checking…' : 'Check as a list of names'}
      </button>
    </div>
  </div>
  );
}
