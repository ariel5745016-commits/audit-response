export function canShareFile(blob: Blob, name: string) {
  const file = new File([blob], name, { type: 'application/pdf' });
  return !!navigator.canShare?.({ files: [file] });
}

export async function sharePdf(blob: Blob, name: string) {
  const file = new File([blob], name, { type: 'application/pdf' });
  await navigator.share({ files: [file], title: name });
}

export function downloadPdf(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
