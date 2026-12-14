import { useEffect, useRef, useState } from 'react';
import { MAX_NOTE, QUICK_PHRASES, STATUS_LABEL, uid, type Finding, type FindingResponse, type Photo, type Status } from '../model';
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
      const failed: string[] = [];
      for (const file of Array.from(files)) {
        try {
          photos.push({ id: uid(), blob: await resizeImage(file) });
        } catch (e) {
          console.error(e);
          failed.push(file.name);
        }
      }
      // A photo marks the finding as done, unless the user already chose another status.
      if (photos.length) onChange((r) => ({ ...r, photos: [...r.photos, ...photos], status: r.status ?? 'done', answeredAt: stamp() }), true);
      if (failed.length) alert(`לא הצלחתי לטעון: ${failed.join(', ')}. נסה לשמור את התמונה כ-JPG ולהוסיף שוב.`);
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
  const addPhrase = (p: string) => onChange((r) => ({ ...r, note: `${r.note.trim()} ${p}`.trim().slice(0, MAX_NOTE), answeredAt: stamp() }), true);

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

        <textarea className="note" rows={3} maxLength={MAX_NOTE} placeholder="הערה (לא חובה)" value={resp.note} onChange={(e) => setNote(e.target.value)} />
        {resp.note.length >= MAX_NOTE && <p className="notice">ההערה הגיעה לאורך המרבי ({MAX_NOTE} תווים). טקסט נוסף לא יישמר.</p>}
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
