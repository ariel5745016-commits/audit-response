import { useState } from 'react';
import { useBlobUrl } from './useBlobUrl';

/** The auditor's photos of a finding; tap to enlarge. */
export function Originals({ photos }: { photos: Blob[] }) {
  const [open, setOpen] = useState<Blob | null>(null);
  const big = useBlobUrl(open ?? undefined);
  if (!photos.length) return null;
  return (
    <div className="originals">
      <div className="originals-title">תמונות מהדוח</div>
      <div className="photos">
        {photos.map((b, i) => (
          <Thumb key={i} blob={b} label={`תמונה ${i + 1} מהדוח`} onOpen={() => setOpen(b)} />
        ))}
      </div>
      {open && big && (
        <button className="lightbox" aria-label="סגור תמונה" onClick={() => setOpen(null)}>
          <img src={big} alt="תמונה מהדוח" />
        </button>
      )}
    </div>
  );
}

function Thumb({ blob, label, onOpen }: { blob: Blob; label: string; onOpen: () => void }) {
  const url = useBlobUrl(blob);
  return (
    <button className="photo original" aria-label={label} onClick={onOpen}>
      {url && <img src={url} alt="" />}
    </button>
  );
}
