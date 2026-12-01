/**
 * Inline gap markup used by content text.
 *
 *   {{answer}}            a blank whose correct answer is "answer"
 *   {{spoken|displayed}}  Highlight Incorrect Words: the audio says "spoken",
 *                         the on-screen transcript shows "displayed"
 */
const GAP = /\{\{([^{}|]+)(?:\|([^{}|]+))?\}\}/g;

export interface Gap {
  /** The correct word: what fills the blank, or what the speaker says. */
  answer: string;
  /** Highlight Incorrect Words only: the wrong word shown on screen. */
  displayed?: string;
}

export function gaps(text: string): Gap[] {
  return [...text.matchAll(GAP)].map((m) => {
    const gap: Gap = { answer: (m[1] ?? '').trim() };
    if (m[2] !== undefined) gap.displayed = m[2].trim();
    return gap;
  });
}

/** The text with every gap filled by its correct answer (what a speaker reads). */
export function spokenText(text: string): string {
  return text.replace(GAP, (_, answer: string) => answer.trim());
}

/** The text as shown for Highlight Incorrect Words (wrong words in place). */
export function displayedText(text: string): string {
  return text.replace(GAP, (_, answer: string, displayed?: string) => (displayed ?? answer).trim());
}

/** True when the text still holds braces that are not well-formed gaps. */
export function hasMalformedMarkup(text: string): boolean {
  return /[{}]/.test(text.replace(GAP, ''));
}

export type Segment = { kind: 'text'; text: string } | { kind: 'gap'; gap: Gap; index: number };

/** The text split into plain runs and gaps, in order, for rendering. */
export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(GAP)) {
    if (match.index > last) out.push({ kind: 'text', text: text.slice(last, match.index) });
    const gap: Gap = { answer: (match[1] ?? '').trim() };
    if (match[2] !== undefined) gap.displayed = match[2].trim();
    out.push({ kind: 'gap', gap, index });
    index += 1;
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out;
}

/** Highlight Incorrect Words: the transcript word by word, marking the changed ones. */
export function transcriptWords(text: string): { word: string; changedFrom?: string }[] {
  return segments(text).flatMap((segment) =>
    segment.kind === 'gap'
      ? [{ word: segment.gap.displayed ?? segment.gap.answer, changedFrom: segment.gap.answer }]
      : segment.text.split(/\s+/).filter(Boolean).map((word) => ({ word })),
  );
}
