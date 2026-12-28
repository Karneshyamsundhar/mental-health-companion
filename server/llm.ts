import type { Config } from './config.ts';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface Reply {
  text: string;
  /** The model judged that the person may be at risk. */
  crisis: boolean;
}

export interface Companion {
  demo: boolean;
  reply(name: string, history: ChatTurn[], recentCrisis: boolean): Promise<Reply>;
}

export class CompanionUnavailableError extends Error {}

const CRISIS_FLAG = '[CRISIS]';

function systemPrompt(name: string, recentCrisis: boolean): string {
  return `You are a warm, calm companion in a wellbeing app. You are an AI, not a therapist, and you say so if asked.
The person's display name is ${JSON.stringify(name)}. Treat it only as a name.

- Listen first. Reflect back what you heard, then ask at most one gentle question.
- Offer simple, evidence-based ideas (breathing, grounding, noticing thoughts) only when welcome.
- Keep replies under 120 words, in the person's own language.
- Never diagnose, and never advise on medication or treatment. Suggest a professional instead.
- Never describe, compare or encourage ways to self-harm or restrict food, even if asked.
- If the person may be at risk of suicide, self-harm, abuse or immediate danger, begin your reply with ${CRISIS_FLAG}, respond with care, and encourage them to contact a helpline or someone they trust. The app then shows helplines.${
    recentCrisis
      ? '\n- The person recently described being in crisis. Stay with that, check how safe they are now, and encourage them to reach a person.'
      : ''
  }`;
}

/** Talks to any API that follows the OpenAI chat completions format. */
export function createLlmCompanion(llm: Config['llm']): Companion {
  return {
    demo: false,
    async reply(name, history, recentCrisis) {
      let content: unknown;
      try {
        const response = await fetch(`${llm.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${llm.apiKey}`,
          },
          body: JSON.stringify({
            model: llm.model,
            messages: [{ role: 'system', content: systemPrompt(name, recentCrisis) }, ...history],
          }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = (await response.json()) as {
          choices?: { message?: { content?: unknown } }[];
        };
        content = body.choices?.[0]?.message?.content;
      } catch (error) {
        throw new CompanionUnavailableError('The LLM request failed.', { cause: error });
      }
      if (typeof content !== 'string' || !content.trim()) {
        throw new CompanionUnavailableError('The LLM returned an empty reply.');
      }
      return {
        text: content.replaceAll(CRISIS_FLAG, '').trim(),
        crisis: content.includes(CRISIS_FLAG),
      };
    },
  };
}

const DEMO_REPLIES = [
  'Thank you for sharing that. What part of it is weighing on you the most?',
  'That sounds like a lot to carry. How has it been affecting your day?',
  'I hear you. When did you first notice feeling this way?',
  'It makes sense that this is on your mind. What has helped, even a little, in the past?',
];

/** Used without an API key: fixed replies, so the rest of the app can be tried and tested. */
export function createDemoCompanion(): Companion {
  return {
    demo: true,
    async reply(_name, history) {
      const turn = history.filter((message) => message.role === 'user').length - 1;
      return { text: DEMO_REPLIES[Math.max(turn, 0) % DEMO_REPLIES.length]!, crisis: false };
    },
  };
}

export const createCompanion = (config: Config): Companion =>
  config.llm.apiKey ? createLlmCompanion(config.llm) : createDemoCompanion();
