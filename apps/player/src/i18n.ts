import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import es from './locales/es.json';
import pt from './locales/pt-BR.json';

export const languages = [['en', 'English'], ['pt-BR', 'Português'], ['es', 'Español']] as const;
void i18n.use(initReactI18next).init({
  fallbackLng: 'en', lng: 'en',
  resources: { en: { translation: en }, es: { translation: es }, 'pt-BR': { translation: pt } },
  interpolation: { escapeValue: false },
});
