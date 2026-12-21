import React from 'react';
import { useTranslation } from 'react-i18next';
import { Globe } from 'lucide-react';

export const LanguageSwitcher: React.FC = () => {
  const { i18n } = useTranslation();

  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-800">
      <Globe className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
      <select
        aria-label="Select language"
        value={i18n.language}
        onChange={(e) => i18n.changeLanguage(e.target.value)}
        className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none dark:text-slate-200"
      >
        <option value="en">EN</option>
        <option value="hi">हि</option>
        <option value="mr">म</option>
      </select>
    </div>
  );
};
