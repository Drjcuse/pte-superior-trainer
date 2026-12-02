import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../config.ts';
import type { Visual } from '../content/schemas.ts';
import {
  imageFacts,
  scoreDescribeImage,
  scoreGroupDiscussion,
  scoreRespondToSituation,
  scoreRetellLecture,
} from './speaking-content.ts';
import { templateRisk } from './template-risk.ts';

const point = (p: string, ...keywords: string[]) => ({ point: p, keywords });
const met = (result: { checks: { id: string; met: boolean }[] }) => result.checks.filter((c) => c.met).map((c) => c.id);

describe('Describe Image content (estimate)', () => {
  const bar: Visual = {
    kind: 'bar',
    title: 'Annual rainfall',
    yLabel: 'Rainfall',
    unit: 'mm',
    categories: ['Perth', 'Hobart', 'Darwin'],
    series: [{ name: '2024', values: [730, 615, 1720] }],
  };
  const rubric = {
    mainTrend: point('Darwin is by far the wettest', 'Darwin', 'wettest'),
    comparison: point('Darwin has more than double Perth', 'double', 'Perth'),
    conclusion: point('The tropical north gets most rain', 'tropical', 'north'),
  };
  const item = { image: bar, rubric };

  it('6 when the type, main trend, two exact figures, a comparison and a conclusion are all there', () => {
    const answer =
      'This bar chart shows annual rainfall. Darwin is the wettest city at 1,720 mm, more than double Perth at 730 mm. Overall the tropical north receives the most rain.';
    const result = scoreDescribeImage(item, answer, defaultConfig);
    expect(result).toMatchObject({ score: 6, max: 6 });
    expect(met(result)).toEqual(['image-type', 'main-trend', 'exact-figures', 'comparison', 'conclusion']);
  });

  it('loses the figures check for rounded numbers or a single figure', () => {
    const vague = 'This bar graph shows Darwin is the wettest, at around 1700, and Hobart has 615.';
    expect(met(scoreDescribeImage(item, vague, defaultConfig))).toEqual(['image-type', 'main-trend']);
  });

  it('0 for a response that describes nothing in the image', () => {
    expect(scoreDescribeImage(item, 'I think rain is nice.', defaultConfig).score).toBe(0);
  });

  it('checks labels instead of figures for a process or a map', () => {
    const process: Visual = {
      kind: 'process',
      title: 'Water cycle',
      cyclic: true,
      steps: [{ label: 'Evaporation' }, { label: 'Condensation' }, { label: 'Rainfall' }],
    };
    const result = scoreDescribeImage({ image: process, rubric }, 'The diagram moves from evaporation to condensation.', defaultConfig);
    expect(met(result)).toEqual(['image-type', 'exact-figures']);
    expect(met(scoreDescribeImage({ image: process, rubric }, 'The cycle starts with evaporation.', defaultConfig))).toEqual(['image-type']);
  });

  it('reads the exact figures or labels from every kind of image', () => {
    expect(imageFacts({ ...bar, kind: 'line' }).figures).toEqual([730, 615, 1720]);
    expect(imageFacts({ kind: 'pie', title: 't', unit: '%', slices: [{ label: 'a', value: 60 }, { label: 'b', value: 40 }] }).figures).toEqual([60, 40]);
    expect(imageFacts({ kind: 'table', title: 't', columns: ['City', 'mm'], rows: [['Perth', 730], ['Hobart', 615]] }).figures).toEqual([730, 615]);
    expect(imageFacts({ kind: 'map', title: 't', regions: [{ label: 'Library', x: 0, y: 0, width: 10, height: 10 }] }).labels).toEqual(['Library']);
  });
});

describe('Re-tell Lecture content (estimate)', () => {
  const item = {
    rubric: {
      topic: point('Urban heat islands', 'heat island'),
      keyPoints: [point('Concrete stores heat', 'concrete'), point('Trees cool streets', 'trees', 'cool'), point('Night temperatures stay high', 'night')],
    },
  };

  it('covers the topic and each key point', () => {
    const full = 'The lecture explained the urban heat island. Concrete stores heat, trees cool the streets, and at night it stays warm.';
    expect(scoreRetellLecture(item, full, defaultConfig)).toMatchObject({ score: 6, max: 6 });
  });

  it('gives part credit for part of the points', () => {
    const half = scoreRetellLecture(item, 'It was about the heat island and concrete.', defaultConfig);
    expect(met(half)).toEqual(['topic', 'key-point-1']);
    expect(half.score).toBe(3);
  });
});

describe('Summarize Group Discussion content (estimate)', () => {
  const item = {
    rubric: {
      topic: point('Library opening hours', 'library', 'hours'),
      speakers: [
        { speaker: 'Ana', points: [point('Wants 24-hour opening', 'all night')] },
        { speaker: 'Ben', points: [point('Worried about cost', 'cost')] },
        { speaker: 'Cy', points: [point('Suggests a trial', 'trial')] },
      ],
      agreements: [point('All agree exam weeks matter', 'exam')],
      disagreements: [point('They differ on funding', 'funding')],
    },
  };

  it('6 when every speaker and the agreement are covered', () => {
    const full = 'They discussed library hours. Ana wants it open all night, Ben raised the cost, and Cy proposed a trial. They agreed exam weeks matter.';
    expect(scoreGroupDiscussion(item, full, defaultConfig).score).toBe(6);
  });

  it('loses credit for a speaker left out and for no agreement or disagreement', () => {
    const partial = scoreGroupDiscussion(item, 'The library hours came up. One wants all night and another wants a trial.', defaultConfig);
    expect(met(partial)).toEqual(['topic', 'speaker-Ana', 'speaker-Cy']);
  });

  it('accepts a disagreement in place of an agreement', () => {
    expect(met(scoreGroupDiscussion(item, 'They split on funding.', defaultConfig))).toEqual(['agreement']);
  });
});

describe('Respond to a Situation content (estimate)', () => {
  const item = {
    rubric: {
      relationship: 'formal' as const,
      greetings: ['Good morning', 'Hello Professor'],
      request: point('Ask for an extension', 'extension'),
      reason: point('Was ill last week', 'ill'),
    },
  };

  it('6 for greeting, early request, reason, restated request and a polite first-person form', () => {
    const full =
      'Good morning Professor Lee. Could I please have an extension on my essay? I was ill last week and fell behind on the research. I would be grateful for a short extension.';
    expect(scoreRespondToSituation(item, full, defaultConfig)).toMatchObject({ score: 6, max: 6 });
  });

  it('loses credit when the request only comes at the end and is not restated', () => {
    const late = 'Good morning Professor Lee. Last week I was ill and I missed several classes and fell behind badly. Could I have an extension?';
    expect(met(scoreRespondToSituation(item, late, defaultConfig))).toEqual(['greeting', 'reason', 'register']);
  });

  it('loses the greeting and register checks for a blunt answer', () => {
    expect(met(scoreRespondToSituation(item, 'Extension needed. Ill. Extension needed.', defaultConfig))).toEqual(['request-early', 'reason', 'request-restated']);
    const curt = 'I need an extension now because I was ill, so I need an extension.';
    expect(met(scoreRespondToSituation(item, curt, defaultConfig))).toEqual(['request-early', 'reason', 'request-restated']);
  });
});

describe('template risk', () => {
  const material = ['Annual rainfall in Perth, Hobart and Darwin', 'Darwin is by far the wettest'];

  it('does not flag a response whose sentences all use the prompt', () => {
    const result = templateRisk('Darwin has the highest rainfall. Perth is much drier than Hobart.', material, defaultConfig);
    expect(result).toMatchObject({ risk: false, genericShare: 0, genericSentences: [], matchedPhrases: [] });
  });

  it('flags a response made mostly of sentences that fit any prompt', () => {
    const scripted = 'The given image is very informative. It provides a clear picture of the topic. There is a lot to learn. Darwin is wet.';
    const result = templateRisk(scripted, material, defaultConfig);
    expect(result.risk).toBe(true);
    expect(result.genericShare).toBe(0.75);
    expect(result.matchedPhrases).toEqual(['the given image', 'is very informative', 'provides a clear picture']);
  });

  it('counts a filler phrase as generic even beside a prompt word', () => {
    expect(templateRisk('The given image shows rainfall.', material, defaultConfig).genericSentences).toHaveLength(1);
  });

  it('threshold is a setting, and an empty response is not flagged', () => {
    const half = 'Darwin is the wettest city. Everything is interesting.';
    expect(templateRisk(half, material, defaultConfig).risk).toBe(false);
    expect(templateRisk(half, material, { heuristics: { ...defaultConfig.heuristics, templateRiskShare: 0.4 } }).risk).toBe(true);
    expect(templateRisk('', material, defaultConfig)).toMatchObject({ risk: false, genericShare: 0 });
  });
});
