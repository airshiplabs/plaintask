// suggest.ts - what to offer while a person types a new task or a find: a field name, a day, a repeat rule or a tag. No IO.
import { dateOfWhenWord, shortDate } from './dates.ts';

export interface Suggestion {
  /** The text that takes the place of the word at the caret. */
  readonly insert: string;
  readonly label: string;
  readonly note?: string;
}

/** The word at the caret, from `start` to `end`, and what may take its place. */
export interface Suggestions { readonly start: number; readonly end: number; readonly items: readonly Suggestion[] }

const MOST = 8;
const KEYS = ['when:', 'due:', 'repeat:'] as const;
const DAY_WORDS = ['today', 'tomorrow', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
const RULES = ['daily', 'weekly', 'monthly', 'yearly'] as const;
const VALUE = /^(when|due|repeat):(.*)$/;
const blank = (c: string | undefined) => c === ' ' || c === '\t';

/** What to offer for the word at `caret` in `text`. `tags` are the folder's tags without `#`. Nothing is offered for a
    word that already reads as what it would become. */
export function suggestions(text: string, caret: number, today: string, tags: readonly string[]): Suggestions {
  let start = caret, end = caret;
  while (start > 0 && !blank(text[start - 1])) start--;
  while (end < text.length && !blank(text[end])) end++;
  const typed = text.slice(start, caret), lower = typed.toLowerCase(), whole = text.slice(start, end);
  const offered = (items: Suggestion[]) => ({ start, end, items: items.filter(item => item.insert !== whole).slice(0, MOST) });
  if (typed.startsWith('#')) {
    const part = lower.slice(1);
    return offered(tags.filter(tag => tag.toLowerCase().startsWith(part)).map(tag => ({ insert: '#' + tag, label: '#' + tag })));
  }
  const value = VALUE.exec(lower);
  if (value) {
    const key = value[1]!, part = value[2]!;
    if (key === 'repeat') return offered(RULES.filter(rule => rule.startsWith(part)).map(rule => ({ insert: 'repeat:' + rule, label: rule })));
    const words: string[] = [...DAY_WORDS, ...(key === 'when' ? ['someday'] : [])];
    return offered(words.filter(word => word.startsWith(part)).map(word => {
      const date = dateOfWhenWord(word, today);
      return { insert: key + ':' + word, label: word, ...(date !== null && { note: shortDate(date, today) }) };
    }));
  }
  if (lower.length < 2) return { start, end, items: [] };
  return offered(KEYS.filter(key => key.startsWith(lower) && key !== lower).map(key => ({ insert: key, label: key })));
}

/** The text and caret after a suggestion takes the place of the word at the caret. A finished value is followed by a space. */
export function accept(text: string, at: Suggestions, item: Suggestion): { readonly text: string; readonly caret: number } {
  const open = item.insert.endsWith(':');
  const after = text.slice(at.end);
  const gap = open || blank(after[0]) ? '' : ' ';
  const next = text.slice(0, at.start) + item.insert + gap + after;
  const caret = at.start + item.insert.length + (open ? 0 : 1);
  return { text: next, caret: Math.min(caret, next.length) };
}
