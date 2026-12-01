/** Words as the test counts them: runs of non-whitespace. */
export function words(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

export function countWords(text: string): number {
  return words(text).length;
}
