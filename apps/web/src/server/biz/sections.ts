/** Section name helpers. */
export function cleanName(name: {
  fr: string;
  ar?: string | null;
  en?: string | null;
}): Record<string, string> {
  const out: Record<string, string> = { fr: name.fr.trim() };
  if (name.ar && name.ar.trim()) out.ar = name.ar.trim();
  if (name.en && name.en.trim()) out.en = name.en.trim();
  return out;
}
