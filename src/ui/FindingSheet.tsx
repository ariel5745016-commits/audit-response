import { useEffect, useRef, useState } from 'react';
import { QUICK_PHRASES, STATUS_LABEL, uid, type Finding, type FindingResponse, type Photo, type Status } from '../model';
import { resizeImage } from '../image';
import { Originals } from './Originals';
import { useBlobUrl } from './useBlobUrl';

interface Props {
  finding: Finding;
  resp: FindingResponse;
  onChange: (change: (r: FindingResponse) => FindingResponse, immediate?: boolean) => void;
  onClose: () => void;
}

const STATUSES: Status[] = ['done', 'partial', 'notdone'];

export function FindingSheet({ finding: f, resp, onChange, onClose }: Props) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  const stamp = () => new Date().toISOString();

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      const photos: Photo[] = [];
      for (const file of Array.from(files)) photos.push({ id: uid(), blob: await resizeImage(file) });
      // A photo marks the finding as done, unless the user already chose another status.
      onChange((r) => ({ ...r, photos: [...r.photos, ...photos], status: r.status ?? 'done', answeredAt: stamp() }), true);
    } catch (e) {
      console.error(e);
      alert('לא הצלחתי לטעון את התמונה.');
    } finally {
      setBusy(false);
      if (camera.current) camera.current.value = '';
      if (gallery.current) gallery.current.value = '';
    }
  }

  const removePhoto = (id: string) => onChange((r) => ({ ...r, photos: r.photos.filter((p) => p.id !== id) }), true);
  const setStatus = (s: Status) =>
    onChange((r) => ({ ...r, status: r.status === s ? undefined : s, answeredAt: stamp() }), true);
  const setNote = (note: string) => onChange((r) => ({ ...r, note, answeredAt: stamp() }));
  const addPhrase = (p: string) => onChange((r) => ({ ...r, note: `${r.note.trim()} ${p}`.trim(), answeredAt: stamp() }), true);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`ממצא ${f.num}`} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-head">
          <span className="num-badge">{f.num}</span>
          {f.isRepeat && <span className="repeat-tag">חוזר ×{f.repeatCount}</span>}
          <span className="due">יעד: {f.dueDate || '—'}</span>
          <button className="icon-btn close" aria-label="סגור" onClick={onClose}>✕</button>
        </div>
        <p className="sheet-desc">{f.description}</p>

        <Originals photos={f.originals ?? []} />

        {resp.status && <div className={`stamp ${resp.status}`}>{STATUS_LABEL[resp.status]}</div>}

        <div className="photo-actions">
          <button className="btn-primary big" disabled={busy} onClick={() => camera.current?.click()}>
            📷 {busy ? 'מעבד…' : 'צלם'}
          </button>
          <button className="btn-secondary big" disabled={busy} onClick={() => gallery.current?.click()}>
            🖼 מהגלריה
          </button>
        </div>
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => addPhotos(e.target.files)} />
        <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => addPhotos(e.target.files)} />

        {resp.photos.length > 0 && (
          <div className="photos">
            {resp.photos.map((p) => (
              <PhotoThumb key={p.id} photo={p} onRemove={() => removePhoto(p.id)} />
            ))}
          </div>
        )}

        <div className="status-buttons">
          {STATUSES.map((s) => (
            <button key={s} className={`status-btn ${s}` + (resp.status === s ? ' active' : '')} onClick={() => setStatus(s)}>
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>

        <textarea className="note" rows={3} placeholder="הערה (לא חובה)" value={resp.note} onChange={(e) => setNote(e.target.value)} />
        <div className="phrases">
          {QUICK_PHRASES.map((p) => (
            <button key={p} className="chip" onClick={() => addPhrase(p)}>{p}</button>
          ))}
        </div>

        <button className="btn-secondary big done-btn" onClick={onClose}>סיום</button>
      </div>
    </div>
  );
}

function PhotoThumb({ photo, onRemove }: { photo: Photo; onRemove: () => void }) {
  const url = useBlobUrl(photo.blob);
  return (
    <div className="photo">
      {url && <img src={url} alt="" />}
      <button className="photo-remove" aria-label="הסר תמונה" onClick={() => confirm('להסיר את התמונה?') && onRemove()}>✕</button>
    </div>
  );
}
