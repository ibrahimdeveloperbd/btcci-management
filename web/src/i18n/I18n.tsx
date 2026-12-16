import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { bn, en, type DictKey } from './dict';

type Lang = 'en' | 'bn';
type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (k: DictKey) => string; pick: (o: Record<string, unknown> | null | undefined, field: string) => string };
const I18nCtx = createContext<Ctx>(null as never);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('btcci.lang') as Lang) || 'en');
  useEffect(() => { try { localStorage.setItem('btcci.lang', lang); } catch { /* ignore */ } document.documentElement.lang = lang; }, [lang]);
  const t = (k: DictKey) => (lang === 'bn' ? bn[k] : undefined) ?? en[k];
  // Picks the *_bn field when Bangla is selected and a value exists; falls back to *_en.
  const pick = (o: Record<string, unknown> | null | undefined, field: string) =>
    String((lang === 'bn' && o?.[`${field}_bn`]) || o?.[`${field}_en`] || '');
  return <I18nCtx.Provider value={{ lang, setLang, t, pick }}>{children}</I18nCtx.Provider>;
}
// eslint-disable-next-line react-refresh/only-export-components
export const useI18n = () => useContext(I18nCtx);
