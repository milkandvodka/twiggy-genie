/** One question to the model, answered as data in a fixed shape. For understanding text, never for enforcing a rule. */
import { generateText, tool, type LanguageModel, type LanguageModelUsage } from 'ai';
import type * as z from 'zod';
import { genieModel, GENIE_OPTIONS } from './genie/model';

const TIMEOUT_MS = 12_000;

export async function ask<S extends z.ZodType>(question: { shape: S; instructions: string; about: string; model?: LanguageModel }): Promise<{ answer: z.output<S>; usage: LanguageModelUsage }> {
  const { shape, instructions, about, model = genieModel() } = question;
  for (let attempt = 1; ; attempt++) {
    const { toolCalls, usage } = await generateText({
      model, instructions, prompt: about, ...GENIE_OPTIONS,
      tools: { answer: tool({ description: 'Give your answer.', inputSchema: shape as z.ZodType<object> }) },
      toolChoice: 'required',
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const parsed = shape.safeParse(toolCalls[0]?.input);
    if (parsed.success) return { answer: parsed.data, usage };
    if (attempt === 2) throw new Error(`The model gave no usable answer: ${JSON.stringify(toolCalls[0]?.input)}`);
  }
}
