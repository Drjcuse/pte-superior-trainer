import { z } from 'zod';

export const SKILLS = ['listening', 'reading', 'writing', 'speaking'] as const;
export const skillSchema = z.enum(SKILLS);
export type Skill = z.infer<typeof skillSchema>;

export const PART_IDS = ['speaking-writing', 'reading', 'listening'] as const;
export const partIdSchema = z.enum(PART_IDS);
export type PartId = z.infer<typeof partIdSchema>;

export const ITEM_TYPE_IDS = [
  'personal-introduction',
  'read-aloud',
  'repeat-sentence',
  'describe-image',
  'retell-lecture',
  'answer-short-question',
  'summarize-group-discussion',
  'respond-to-situation',
  'summarize-written-text',
  'write-essay',
  'fib-dropdown',
  'mc-multiple-reading',
  'reorder-paragraphs',
  'fib-drag-drop',
  'mc-single-reading',
  'summarize-spoken-text',
  'mc-multiple-listening',
  'fib-listening',
  'highlight-correct-summary',
  'mc-single-listening',
  'select-missing-word',
  'highlight-incorrect-words',
  'write-from-dictation',
] as const;
export const itemTypeIdSchema = z.enum(ITEM_TYPE_IDS);
export type ItemTypeId = z.infer<typeof itemTypeIdSchema>;

const rangeSchema = z
  .strictObject({ min: z.number().nonnegative(), max: z.number().positive() })
  .refine((r) => r.min <= r.max, 'min must not exceed max');

const inputSchema = z.strictObject({
  kind: z.enum(['prompt', 'text', 'image', 'audio', 'audio+text']),
  maxWords: z.number().int().positive().optional(),
  audioSeconds: rangeSchema.optional(),
  speakers: z.number().int().positive().optional(),
  imageLeadSeconds: z.number().positive().optional(),
  optionalImage: z.boolean().optional(),
  note: z.string().optional(),
});

const prepSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('none') }),
  z.strictObject({
    kind: z.literal('fixed'),
    seconds: z.number().int().positive(),
    starts: z.enum(['on-load', 'before-audio', 'after-audio']),
    note: z.string().optional(),
  }),
  z.strictObject({
    kind: z.literal('by-length'),
    minSeconds: z.number().int().positive(),
    maxSeconds: z.number().int().positive(),
  }),
]);

const responseSchema = z.discriminatedUnion('kind', [
  // maxSeconds null = varies with the text length (Read Aloud); the formula lives in config.
  z.strictObject({
    kind: z.literal('record'),
    maxSeconds: z.number().int().positive().nullable(),
    note: z.string().optional(),
  }),
  z.strictObject({
    kind: z.literal('item-timer'),
    seconds: z.number().int().positive(),
    note: z.string().optional(),
  }),
  z.strictObject({ kind: z.literal('section-timer') }),
]);

const recordingSchema = z.strictObject({
  tone: z.boolean(),
  silenceCutoffSeconds: z.number().positive(),
  // confirmed = stated by Pearson for this item; general = stated for speaking items in
  // the 2023 Test Tips; unconfirmed = new 2025 item, so the cutoff is a config switch.
  silenceRule: z.enum(['confirmed', 'general', 'unconfirmed']),
});

export const TRAIT_IDS = [
  'content',
  'pronunciation',
  'oral-fluency',
  'vocabulary',
  'form',
  'grammar',
  'development-structure-coherence',
  'general-linguistic-range',
  'vocabulary-range',
  'spelling',
] as const;
export const traitIdSchema = z.enum(TRAIT_IDS);
export type TraitId = z.infer<typeof traitIdSchema>;

const traitSchema = z.strictObject({
  id: traitIdSchema,
  // null = varies per item (Read Aloud content).
  max: z.number().int().positive().nullable(),
  humanReviewed: z.boolean(),
  note: z.string().optional(),
});

const formRuleSchema = z.strictObject({
  singleSentence: z.boolean(),
  bands: z
    .array(
      z.strictObject({
        score: z.number().int().positive(),
        minWords: z.number().int().positive(),
        maxWords: z.number().int().positive(),
      }),
    )
    .min(1),
  zeroIf: z.array(z.enum(['all-caps', 'no-punctuation', 'bullets', 'bullets-or-very-short-sentences'])),
});
export type FormRule = z.infer<typeof formRuleSchema>;

const scoringSchema = z
  .strictObject({
    method: z.enum([
      'unscored',
      'traits',
      'single-answer',
      'per-blank',
      'per-word',
      'plus-minus',
      'adjacent-pairs',
    ]),
    traits: z.array(traitSchema),
    // null = depends on the item (see rawMaxBasis).
    rawMax: z.number().int().nonnegative().nullable(),
    rawMaxBasis: z.string().optional(),
    // A score of 0 on any of these traits zeroes the whole item.
    gateTraits: z.array(traitIdSchema).optional(),
    form: formRuleSchema.optional(),
    zeroTriggers: z.array(z.string()),
  })
  .superRefine((s, ctx) => {
    if (s.rawMax === null && !s.rawMaxBasis) {
      ctx.addIssue({ code: 'custom', message: 'rawMaxBasis is required when rawMax is null' });
    }
    const traitIds = s.traits.map((t) => t.id);
    for (const gate of s.gateTraits ?? []) {
      if (!traitIds.includes(gate)) {
        ctx.addIssue({ code: 'custom', message: `gate trait "${gate}" is not one of the item's traits` });
      }
    }
    if (s.form && !traitIds.includes('form')) {
      ctx.addIssue({ code: 'custom', message: 'form rules need a form trait' });
    }
    if (s.rawMax !== null && s.method === 'traits') {
      const sum = s.traits.reduce((total, t) => total + (t.max ?? 0), 0);
      if (sum !== s.rawMax) {
        ctx.addIssue({ code: 'custom', message: `rawMax ${s.rawMax} does not equal the trait sum ${sum}` });
      }
    }
  });

export const itemSpecSchema = z
  .strictObject({
    id: itemTypeIdSchema,
    number: z.number().int().min(0).max(22),
    name: z.string().min(1),
    abbr: z.string().min(1),
    part: partIdSchema,
    countPerMock: rangeSchema,
    input: inputSchema,
    prep: prepSchema,
    response: responseSchema,
    recording: recordingSchema.optional(),
    interaction: z.enum([
      'speak',
      'type',
      'dropdown',
      'multi-select',
      'single-select',
      'reorder',
      'drag-drop',
      'type-gaps',
      'highlight-words',
    ]),
    notes: z.boolean(),
    skills: z.array(skillSchema),
    scoring: scoringSchema,
  })
  .superRefine((item, ctx) => {
    if ((item.response.kind === 'record') !== (item.recording !== undefined)) {
      ctx.addIssue({ code: 'custom', message: 'recording rules are required for, and only for, recorded responses' });
    }
  });
export type ItemSpec = z.infer<typeof itemSpecSchema>;

export const testSpecSchema = z
  .strictObject({
    formatVersion: z.string(),
    source: z.string(),
    test: z.strictObject({
      scoredItemTypes: z.number().int().positive(),
      totalQuestions: rangeSchema,
      approxMinutes: z.number().positive(),
      maxMinutes: z.number().positive(),
      scoreScale: rangeSchema,
    }),
    parts: z.array(
      z.strictObject({
        id: partIdSchema,
        name: z.string(),
        minutes: rangeSchema,
        timer: z.enum(['per-item', 'shared']),
        note: z.string().optional(),
      }),
    ),
    items: z.array(itemSpecSchema),
  })
  .superRefine((spec, ctx) => {
    const ids = spec.items.map((i) => i.id);
    for (const id of ITEM_TYPE_IDS) {
      if (ids.filter((x) => x === id).length !== 1) {
        ctx.addIssue({ code: 'custom', message: `item type "${id}" must appear exactly once` });
      }
    }
    spec.items.forEach((item, index) => {
      if (item.number !== index) {
        ctx.addIssue({ code: 'custom', message: `item "${item.id}" is out of test order` });
      }
    });
  });
export type TestSpec = z.infer<typeof testSpecSchema>;
