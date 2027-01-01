/** A text for people: English with {placeholders}. Each interface translates it and then fills them in. */
export type Message = string | { text: string; params: Record<string, Param> };
/** A nested message is translated too; strings and numbers are data and stay as they are. */
export type Param = string | number | Message;

/** Marks an English text as translatable and keeps its values apart. */
export function msg(text: string): string;
export function msg(text: string, params: Record<string, Param>): Message;
export function msg(text: string, params?: Record<string, Param>): Message {
  return params ? { text, params } : text;
}

export function render(message: Message, translate: (text: string) => string = (text) => text): string {
  if (typeof message === 'string') return translate(message);
  const value = (param: Param) => (typeof param === 'object' ? render(param, translate) : String(param));
  return translate(message.text).replace(/\{(\w+)\}/g, (match, key: string) => (key in message.params ? value(message.params[key]!) : match));
}
