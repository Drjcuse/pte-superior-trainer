import { fileMistakes, findMistakes } from '../analytics/notebook.ts';
import type { AppConfig } from '../config.ts';
import type { ContentItem } from '../content/schemas.ts';
import type { ObjectiveResponse } from '../engine/score.ts';
import { getNotebookEntries, putNotebookEntries } from './db.ts';

/** Files the words missed in a Write from Dictation or Listening blanks answer into the notebook. */
export async function recordMistakes(
  item: ContentItem,
  response: ObjectiveResponse,
  config: Pick<AppConfig, 'typedAnswersCaseSensitive' | 'typedAnswersPunctuationSensitive' | 'wfdOrderSensitive'>,
): Promise<void> {
  if (item.type !== 'write-from-dictation' && item.type !== 'fib-listening') return;
  const answer = response.kind === 'text' ? response.text : response.kind === 'blanks' ? response.values : '';
  const mistakes = findMistakes(item, answer, {
    caseSensitive: config.typedAnswersCaseSensitive,
    punctuationSensitive: config.typedAnswersPunctuationSensitive,
    orderSensitive: config.wfdOrderSensitive,
  });
  if (mistakes.length === 0) return;
  const existing = await getNotebookEntries(mistakes.map((m) => m.key));
  await putNotebookEntries(fileMistakes(existing, mistakes, new Date().toISOString()));
}
