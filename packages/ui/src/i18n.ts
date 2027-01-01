/*
 * The panel writes each text once, in English. Other languages are dictionaries keyed
 * by that text, shared with the component library so its own texts follow too.
 */
import { addMessages, setLocale, translate } from '@sillarui/core';
import { msg, render, type Message, type Param } from '@deploy/contracts';
import { useSyncExternalStore } from 'react';

export const LANGUAGES = [{ code: 'en', name: 'English' }, { code: 'es', name: 'Español' }] as const;
export type Language = (typeof LANGUAGES)[number]['code'];
export type Dictionaries = Partial<Record<Language, Record<string, string>>>;

const KEY = 'language';
const known = (code: string | undefined): code is Language => LANGUAGES.some((l) => l.code === code);

function preferred(): Language {
  const chosen = globalThis.localStorage?.getItem(KEY) ?? undefined;
  if (known(chosen)) return chosen;
  return globalThis.navigator?.languages?.map((tag) => tag.split('-')[0]).find(known) ?? 'en';
}

export let language = preferred();
const listeners = new Set<() => void>();

export function initLanguage(dictionaries: Dictionaries) {
  for (const [code, entries] of Object.entries(dictionaries)) addMessages(code, entries);
  apply();
}

function apply() {
  setLocale(language);
  document.documentElement.lang = language;
}

/** Calls the listener after every change of language; returns how to stop. */
export function onLanguageChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function chooseLanguage(code: Language) {
  globalThis.localStorage?.setItem(KEY, code);
  language = code;
  apply();
  listeners.forEach((listener) => listener());
}

/** Texts are translated while rendering: whoever renders the app calls this to repaint it in place. */
export const useLanguage = () => useSyncExternalStore(onLanguageChange, () => language);

export function t(message: Message, params?: Record<string, Param>): string;
export function t(message: Message | undefined): string | undefined;
export function t(message: Message | undefined, params?: Record<string, Param>) {
  if (message === undefined) return undefined;
  return render(params ? msg(message as string, params) : message, (text) => translate(text, language));
}

export const formatDate = (date: string | number | Date, options?: Intl.DateTimeFormatOptions) => new Date(date).toLocaleDateString(language, options);
export const formatDateTime = (date: string | number | Date, options?: Intl.DateTimeFormatOptions) => new Date(date).toLocaleString(language, options);

export const formatList = (items: string[]) => new Intl.ListFormat(language).format(items);
