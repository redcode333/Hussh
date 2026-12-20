import type { DoneFile, DropView, RecentFile } from '../../shared/drop.ts';
import type { HusshApi } from '../../shared/types.ts';
import { riskColour } from '../colours.ts';
import { nameOf } from '../labels.ts';

function Recent({ files }: { files: RecentFile[] }) {
  if (files.length === 0) return null;
  return (
    <ul className="recent" aria-label="Recent files">
      {files.map((f) => (
        <li key={f.id}>
          <span className="mono ellipsis" title={f.name}>{f.name}</span>
          <span style={{ color: riskColour(f.before) }}>{f.before}</span>
          <span aria-hidden="true">→</span>
          <span style={{ color: riskColour(f.after) }}>{f.after}</span>
        </li>
      ))}
    </ul>
  );
}

/** Nothing to clean, so there is no copy to drag: the original can go as it is. */
function Clean({ file, api }: { file: DoneFile; api: HusshApi }) {
  const { unchecked = 0 } = file;
  return (
    <>
      <div className="tile half safe">
        <span className="mono ellipsis" title={file.name}>{file.name}</span>
        <strong>
          {unchecked ? 'Nothing sensitive found in the files Hussh can read' : 'Nothing sensitive found, safe to upload as is'}
        </strong>
        {unchecked > 0 && <span className="small note">{unchecked} {unchecked === 1 ? 'file was' : 'files were'} not checked</span>}
        {file.note && <span className="small">{file.note}</span>}
      </div>
      <div className="actions">
        <button type="button" className="secondary press" onClick={() => void api.resetDrop()}>Drop another</button>
      </div>
    </>
  );
}

function Done({ file, api }: { file: DoneFile; api: HusshApi }) {
  const risky = file.after >= 51;
  return (
    <>
      <div className="compare">
        <div className="tile half">
          <span className="mono ellipsis" title={file.name}>{file.name}</span>
          <span className="mid" style={{ color: riskColour(file.before) }}>{file.before}<small>risk before</small></span>
          <ul className="counts">
            {file.counts.map((c) => <li key={c.type}>{c.count} × {nameOf(c.type)}</li>)}
          </ul>
        </div>
        <div className={risky ? 'tile half' : 'tile half safe'}>
          <span className="mono ellipsis" title={file.outName}>{file.outName}</span>
          <span className="mid" style={{ color: riskColour(file.after) }}>
            {file.after}<small>{risky ? 'still risky: check before sharing' : 'risk after'}</small>
          </span>
          <span className="small">{file.kept}</span>
          {file.note && <span className="small note">{file.note}</span>}
        </div>
      </div>
      <div className="actions">
        <button
          type="button" className="primary press grab" draggable title="Drag this onto the AI tool"
          onDragStart={(e) => {
            e.preventDefault();
            api.dragOut(file.id);
          }}
        >Drag cleaned file into AI</button>
        <button type="button" className="secondary press" onClick={() => void api.showInFolder(file.id)}>Show in folder</button>
        <button type="button" className="secondary press" onClick={() => void api.resetDrop()}>Drop another</button>
      </div>
    </>
  );
}

export function Drop({ drop, api }: { drop: DropView; api: HusshApi }) {
  // The file just shown is not repeated underneath.
  const earlier = drop.phase === 'done' ? drop.recent.filter((f) => f.id !== drop.file.id) : drop.recent;
  return (
    <div className="enter drop">
      {(drop.phase === 'empty' || drop.phase === 'error') && (
        <div className="dropzone">
          {drop.phase === 'error' && <span className="problem" role="alert">{drop.name}: {drop.message}</span>}
          <strong>Drop a file before you upload it to AI · nothing leaves this laptop</strong>
          <span className="small">Text, code, CSV, Excel, PDF, Word and zip, up to 50 MB</span>
          <button type="button" className="secondary press chip" onClick={() => void api.chooseFiles()}>Choose file</button>
        </div>
      )}
      {drop.phase === 'scanning' && (
        <div className="tile scanning">
          <div className="row">
            <span className="title ellipsis">Reading {drop.name}</span>
            {drop.waiting > 0 && <span className="small">{drop.waiting} more waiting</span>}
            <button type="button" className="secondary press chip end" onClick={() => void api.cancelDrop()}>Cancel</button>
          </div>
          <div
            className="track" role="progressbar" aria-label="Reading the file"
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(drop.progress * 100)}
          >
            <div className="bar" style={{ width: `${Math.max(4, drop.progress * 100)}%` }} />
          </div>
        </div>
      )}
      {drop.phase === 'done' && (drop.file.outName
        ? <Done key={drop.file.id} file={drop.file} api={api} />
        : <Clean key={drop.file.id} file={drop.file} api={api} />)}
      {drop.phase !== 'scanning' && <Recent files={earlier} />}
    </div>
  );
}
