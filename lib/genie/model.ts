import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

export const MODEL = 'deepseek-v4.1-flash:cloud';

export const genieModel = () =>
  createOpenAICompatible({
    name: 'ollama',
    baseURL: 'https://ollama.com/v1',
    apiKey: process.env.OLLAMA_API_KEY,
    includeUsage: true,
  })(MODEL);

/** Thinking is off: it tripled the wait in a side-by-side test, and the choices here are small. */
export const GENIE_OPTIONS = { temperature: 0, providerOptions: { ollama: { reasoningEffort: 'none' } } };
