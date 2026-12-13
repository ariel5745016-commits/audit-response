// The key stays in this browser. It is never part of the site or of the exported report.
const NAME = 'gemini-key';
export const getKey = () => localStorage.getItem(NAME) ?? '';
export const setKey = (k: string) => (k.trim() ? localStorage.setItem(NAME, k.trim()) : localStorage.removeItem(NAME));
