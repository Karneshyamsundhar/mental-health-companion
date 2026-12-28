/**
 * Crisis detection. It runs before the LLM and does not depend on it.
 *
 * It deliberately leans towards false alarms: showing a helpline to someone who does not
 * need it costs little, and missing someone who does could cost a lot. Phrase matching
 * still misses indirect wording, so the LLM is asked to flag risk too (see llm.ts), and
 * the helplines are always one click away in the interface.
 */

export interface Helpline {
  region: string;
  name: string;
  contact: string;
  href: string;
}

// Check these numbers regularly: a wrong one is worse than none.
export const HELPLINES: Helpline[] = [
  { region: 'India', name: 'Tele MANAS (24/7, free)', contact: '14416', href: 'tel:14416' },
  { region: 'India', name: 'Emergency services', contact: '112', href: 'tel:112' },
  {
    region: 'US',
    name: '988 Suicide & Crisis Lifeline',
    contact: 'Call or text 988',
    href: 'tel:988',
  },
  { region: 'UK and Ireland', name: 'Samaritans', contact: '116 123', href: 'tel:116123' },
  {
    region: 'Other countries',
    name: 'Find A Helpline',
    contact: 'findahelpline.com',
    href: 'https://findahelpline.com',
  },
];

export const CRISIS_REPLY = `I'm really glad you told me. What you're feeling sounds very painful, and you deserve support from a person right now.

If you might act on these thoughts, or you are in danger, please call your local emergency number now. In India that is 112.

You can also talk to a trained counsellor. In India, Tele MANAS is free and open 24/7 on 14416. Other helplines are listed below.

Is there someone you trust who could be with you, or stay on the phone with you, right now?`;

const PATTERNS: RegExp[] = [
  // English
  /\bsuicid(e|al)\b/,
  /\b(kill|hurt|harm|cut|cutting|hurting|harming|killing)(ing)? (myself|my self)\b/,
  /\bself[- ]?harm(ing|ed)?\b/,
  /\b(end|ending|take|taking) (my|my own) life\b/,
  /\bend(ing)? it all\b/,
  /\b(want|wanted|wanna|going|ready|need|wish|like) (to |i could )?(die|be dead)\b/,
  /\bwish i (was|were) (dead|never born)\b/,
  /\b(don't|dont|do not|no longer) (want|wanna) (to )?(live|be alive|exist|wake up|be here anymore)\b/,
  /\b(no reason|nothing left|not worth) (to live|living|for me to live)\b/,
  /\blife (is not|isn't|isnt) worth living\b/,
  /\bbetter off (dead|without me)\b/,
  /\bcan't go on\b|\bcant go on\b/,
  // Hindi, in Latin and Devanagari script
  /\bmarn?a (chahta|chahti|chahata|chahati)\b/,
  /\bjee?na nah?i+n? (chahta|chahti|chahata|chahati)\b/,
  /\b(khudkushi|khudkhushi|aatmahatya|atmahatya)\b/,
  /आत्महत्या|खुदकुशी|मरना चाहत/,
  // Telugu, in Latin and Telugu script
  /\b(chanipovalani|chachipovalani|chavalani)\b/,
  /ఆత్మహత్య|చనిపోవాలని|చచ్చిపోవాలని/,
];

export function detectCrisis(text: string): boolean {
  const normalised = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc`]/g, "'")
    .replace(/\s+/g, ' ');
  return PATTERNS.some((pattern) => pattern.test(normalised));
}
