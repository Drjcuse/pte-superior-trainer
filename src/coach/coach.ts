import type { ItemTypeId } from '../spec/schema.ts';

/**
 * The strategy coach: per item type, the technique and the three mistakes that cost the
 * most. What is scored and the zero triggers are read from the spec (src/spec/items.json),
 * not repeated here. Source: docs/pte-research-report.md, "Fluent, prompt-specific speech
 * beats templates" and the per-item-type spec, which cite Pearson's Score Guide 2026,
 * Speaking Tips (Jan 2026), the SGD and RTS articles and the Test Tips. Where the report
 * marks advice as its own inference, so does the coach ("inferred").
 */
export interface Coaching {
  /** One line: why this item matters for her targets. */
  leverage: string;
  /** The technique, in the order she uses it. */
  technique: string[];
  /** The three mistakes that cost the most. */
  mistakes: [string, string, string];
}

export const MIC_TECHNIQUE = [
  'Headset microphone to the side of your face, a few centimetres away, not in front of your mouth (Pearson Speaking Tips 2026).',
  'Speak at a normal pace and volume, “as if talking on the phone” (Pearson Speaking Tips 2026).',
  'Start speaking as soon as the tone sounds (on Answer Short Question there is no tone): a silence of about 3 seconds can end the recording.',
  'Never restart a sentence. Oral Fluency 5 needs no hesitations, repetitions or false starts; one of them drops you to 4.',
];

export const TEMPLATE_WARNING =
  'Memorised material is scored as irrelevant: a significant amount sets Content to 0 and zeroes the whole item on Describe Image, Re-tell Lecture, Summarize Group Discussion, Respond to a Situation and the Essay. A structure is safe only if every sentence carries something specific to this prompt.';

export const COACHING: Record<ItemTypeId, Coaching> = {
  'personal-introduction': {
    leverage: 'Unscored, but it is sent to the institutions you choose and it is the first recording of the test: use it to settle your voice and mic level.',
    technique: [
      'Use the 25 seconds to pick two or three points: who you are, what you study or do, why you are taking the test.',
      'Speak naturally for most of the 30 seconds; it is a warm-up for the pace you want in Read Aloud.',
    ],
    mistakes: ['Reciting a memorised paragraph in a flat voice.', 'Stopping after a few seconds and sitting in silence.', 'Speaking too close to the mic, so every later item is distorted too.'],
  },
  'read-aloud': {
    leverage: 'Speaking only, 6–7 items, and two thirds of each item is Pronunciation and Oral Fluency: a top lever for Speaking 88.',
    technique: [
      'Use the 30–40 s preparation to read silently and rehearse the hard words in your head.',
      'Mark the pauses: breathe at commas and full stops, and group words into meaningful chunks.',
      'Read at a steady conversational pace; if you fluff a word, keep going. Never go back.',
    ],
    mistakes: [
      'Restarting a sentence after a slip: a false start costs a whole Oral Fluency band.',
      'Reading too fast to sound fluent, then swallowing word endings (plurals, -ed).',
      'Long pauses in the middle of a phrase while decoding a hard word.',
    ],
  },
  'repeat-sentence': {
    leverage: 'Counts for both Listening and Speaking, 10–12 items: the heaviest Speaking item by volume (inferred from counts and dual crediting).',
    technique: [
      'Listen for meaning in chunks of 3–5 words, not word by word.',
      'Copy the speaker’s rhythm and intonation; start as soon as the tone sounds.',
      'If you lose a word, say something natural in its place and keep the flow: hesitations do not cost Content, restarts cost Fluency.',
    ],
    mistakes: ['Correcting yourself or starting again (Pearson: never “correct yourself or start again”).', 'Waiting silently while trying to recall the sentence.', 'Dropping the second half of a long sentence: aim for every word in sequence (Content 3).'],
  },
  'describe-image': {
    leverage: 'Speaking only, 5–6 items, Content reviewed by a human since August 2025.',
    technique: [
      'Say what the image is (type and topic) in the first sentence.',
      'Give the main trend, then the single most significant feature.',
      'Quote exact numbers (“257 minutes, not around 250”), make one comparison, then a one-sentence conclusion.',
    ],
    mistakes: ['A memorised “the image gives information about…” script that fits any chart: Content 0 risk.', 'Listing labels without saying what they show.', 'Giving opinions or reasons the image does not support.'],
  },
  'retell-lecture': {
    leverage: 'Listening and Speaking, 2–3 items, Content reviewed by a human.',
    technique: [
      'Take notes in phrases and symbols: the topic, the key points, how they relate, the conclusion.',
      'Open with the topic, cover each key point with its relationship (because, so, however), close with the speaker’s conclusion.',
      'Fill the 40 seconds with lecture content, not filler.',
    ],
    mistakes: ['Reading out isolated keywords from your notes.', 'Padding with generic sentences (“the speaker also talked about many things”).', 'Running out of time before the conclusion.'],
  },
  'answer-short-question': {
    leverage: 'Listening only, 5–6 items, one point each.',
    technique: ['Start answering at once: there is no tone, and the recording ends if you wait about 3 seconds.', 'Give one word or a few: no full sentence is needed.', 'Unsure? Guess. There is no penalty for a wrong answer.'],
    mistakes: ['Waiting for a tone that never comes.', 'A long answer that wraps the right word in wrong ones.', 'Saying nothing when unsure.'],
  },
  'summarize-group-discussion': {
    leverage: 'New in 2025: Listening and Speaking, 2–3 items, up to 3 minutes of audio, Content reviewed by a human.',
    technique: [
      'Before the audio starts, draw a note grid: Topic, then Speaker 1, 2, 3.',
      'Speakers do not talk in order: file each point under whoever made it.',
      'When the mic opens, give the topic, each speaker’s position, and where they agree and disagree.',
    ],
    mistakes: ['Leaving a speaker out, or giving their view to someone else: both cost Content.', 'Summarising only the first speaker in detail and running out of time.', 'A generic “they discussed different opinions” with no specifics.'],
  },
  'respond-to-situation': {
    leverage: 'New in 2025: Speaking only, 2–3 items. Pearson calls Content “the most critical aspect”.',
    technique: ['Open with a greeting that fits the relationship (manager, friend, neighbour).', 'State the main request early, give a brief reason with a detail, then restate the request.', 'Speak in the first person with polite modals (could, would, might).'],
    mistakes: ['Contradicting the scenario (wrong role, wrong problem).', 'Burying the request at the end.', 'A tone that does not fit the relationship (too casual with a manager, stiff with a friend).'],
  },
  'summarize-written-text': {
    leverage: 'Reading and Writing, 2 items, Form is a hard gate.',
    technique: [
      'Find the main point and one supporting detail.',
      'Write ONE complex sentence linking them (while, whereas, because, which), 25–50 words is comfortable (the gate is 5–75).',
      'Exactly one full stop, at the end. Re-read for grammar.',
    ],
    mistakes: ['Two sentences, or a full stop in the middle: Form 0 zeroes the item.', 'Copying a sentence from the passage instead of combining ideas.', 'Going over 75 words.'],
  },
  'write-essay': {
    leverage: 'Writing only, 1 item, but 26 raw points and most traits are human-reviewed.',
    technique: [
      'Four paragraphs: introduction with your position, two body paragraphs each with one reason and a specific example, conclusion.',
      'Aim for 230–280 words (Form 2 needs 200–300).',
      'Keep the last 2 minutes to proofread spelling: Spelling is 0 for more than one error.',
    ],
    mistakes: ['A memorised essay frame with generic sentences: Content 0 risk, and Pearson runs a template detector on essays.', 'Under 200 or over 300 words (Form 1), or under 120 / over 380 (Form 0).', 'Two or more spelling slips.'],
  },
  'fib-dropdown': {
    leverage: 'Reading, 5–6 items, one point per blank: a top Reading lever.',
    technique: ['Read the whole sentence before choosing.', 'Check grammar first (part of speech, singular or plural, tense), then meaning and collocation.', 'Do not spend more than about 2 minutes on one item: Reading shares one clock.'],
    mistakes: ['Choosing by meaning alone when only one option fits the grammar.', 'Missing collocations (make a decision, not do a decision).', 'Getting stuck on one blank and rushing the last items.'],
  },
  'mc-multiple-reading': {
    leverage: 'Reading, 2–3 items, negatively marked.',
    technique: ['Read the question first, then the text.', 'Select only options you can point to in the text.', 'One sure answer beats two guesses.'],
    mistakes: ['Ticking a guessed option: each wrong click cancels a right one.', 'Choosing an option that is true in general but not stated in the text.', 'Spending too long on it relative to the points available.'],
  },
  'reorder-paragraphs': {
    leverage: 'Reading, 2–3 items, one point per correct adjacent pair.',
    technique: ['Find the opening sentence: it introduces the topic and does not depend on anything before it.', 'Follow references (this, these, such, the latter) and connectors (however, therefore) to chain the rest.', 'Lock in pairs you are sure of: pairs score even if the whole order is not right.'],
    mistakes: ['Starting with a sentence that refers back (“This change…”).', 'Ignoring time order and pronoun references.', 'Rearranging everything after one doubt and losing safe pairs.'],
  },
  'fib-drag-drop': {
    leverage: 'Reading, 4–5 items, one point per blank.',
    technique: ['There are more words than blanks: decide what each gap needs grammatically first.', 'Fill the blanks you are sure of, then use elimination.', 'Words can be moved back or between blanks: check the whole text at the end.'],
    mistakes: ['Using the most familiar word rather than the one that fits.', 'Ignoring the article before the gap (a / an).', 'Leaving a blank empty: an empty blank cannot score.'],
  },
  'mc-single-reading': {
    leverage: 'Reading, 2–3 items, one point each.',
    technique: ['Read the question, then the text.', 'Eliminate options that go beyond the text.', 'Pick the one the text actually supports.'],
    mistakes: ['Choosing an option because it repeats words from the text.', 'Bringing in outside knowledge.', 'Over-thinking a short text and losing time.'],
  },
  'summarize-spoken-text': {
    leverage: 'Listening and Writing, 1 item, its own 10 minutes.',
    technique: ['Notes during the audio: topic, 3–4 main points, conclusion.', 'Write 55–65 words (Form 2 needs 50–70) in your own words.', 'Proofread spelling: more than one error scores Spelling 0.'],
    mistakes: ['Transcribing the lecture instead of summarising it.', 'Under 50 or over 70 words (Form 1), under 40 or over 100 (Form 0).', 'Bullet points or no punctuation: Form 0.'],
  },
  'mc-multiple-listening': {
    leverage: 'Listening, 2–3 items, negatively marked.',
    technique: ['Use the 7 seconds to read the question and options.', 'Note the speaker’s main claims while listening.', 'Select only what you are confident in.'],
    mistakes: ['Ticking options that match a word you heard but not the meaning.', 'Guessing extra options: each wrong click cancels a right one.', 'Not reading the question before the audio.'],
  },
  'fib-listening': {
    leverage: 'Listening, 2–3 items, one point per correctly spelled word.',
    technique: ['Use the 7 seconds to skim the transcript around each gap.', 'Type the first letters while listening, complete the word after.', 'Use Tab to move between gaps; check spelling and endings at the end.'],
    mistakes: ['Misspelling a word you heard correctly: spelling decides the point.', 'Missing plural -s or tense endings.', 'Falling behind the audio while finishing one word.'],
  },
  'highlight-correct-summary': {
    leverage: 'Listening and Reading, 2–3 items, one point each.',
    technique: ['Note the main idea and the speaker’s conclusion while listening.', 'Eliminate summaries that add details not in the audio or reverse the conclusion.', 'Choose the one that covers the whole recording, not one part.'],
    mistakes: ['Picking a summary that is true but covers only one point.', 'Being swayed by shared keywords.', 'Reading all options in full before listening.'],
  },
  'mc-single-listening': {
    leverage: 'Listening, 2–3 items, one point each.',
    technique: ['Use the 5 seconds to read the question.', 'Listen for the speaker’s main point or purpose.', 'Eliminate options that are only partly right.'],
    mistakes: ['Choosing an option because it repeats a word from the audio.', 'Missing the question’s focus (purpose vs detail).', 'Answering from general knowledge.'],
  },
  'select-missing-word': {
    leverage: 'Listening, 1–2 items, one point each.',
    technique: ['Skim the options before the audio starts.', 'Follow the argument: the missing words complete its logic.', 'Pick at the beep; do not wait for more audio.'],
    mistakes: ['Choosing an option that echoes the last sentence’s words, not its logic.', 'Losing track of the argument in a long recording.', 'Not reading the options in advance.'],
  },
  'highlight-incorrect-words': {
    leverage: 'Listening and Reading, 2–3 items, negatively marked.',
    technique: ['Use the 10 seconds to skim the first lines.', 'Follow the transcript with the cursor as the speaker talks.', 'Click only words you are sure differ: substituted words usually sound similar to the originals.'],
    mistakes: ['Clicking on a hunch: each wrong click cancels a right one.', 'Losing your place in the transcript and guessing.', 'Hesitating over one word and missing the next change.'],
  },
  'write-from-dictation': {
    leverage: 'Listening and Writing, 3–4 items, one point per correctly spelled word: the main lever for both skills together.',
    technique: ['Write the first letters of each word while listening, then expand.', 'Use the sentence’s grammar to restore plurals, articles and tense endings.', 'Check every word’s spelling before Next. Re-drill your misses in the Mistake notebook.'],
    mistakes: ['Misspelling a word you heard: a misspelled word scores 0.', 'Dropping small words (a, the, of) and plural -s.', 'Losing the end of the sentence while writing the start.'],
  },
};
