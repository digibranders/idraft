import type { ProjectEngine } from '@/lib/api/types';

/**
 * Whether a platform is of keyword level (Google AI Overview): it is read from the rank checks of a prompt's linked
 * keyword and never asked per prompt, so it takes no prompt text (`max_prompt_chars` 0) and has no price of its own.
 * Run now, cost, schedules, runs and the fan-out leave it out. Whether it has answers to read is `hasAnswers`.
 */
export const isKeywordLevelEngine = (engine: ProjectEngine['engine']): boolean => engine.max_prompt_chars === 0;

/**
 * Whether a keyword level platform has answers to read: one for each prompt with a linked keyword that has a valid
 * check. Every answer read holds them (the prompts summary, the metrics, sources, competitors and the citation board);
 * the fan-out does not, and takes the engines that show their queries instead.
 */
export const hasAnswers = (engine: ProjectEngine['engine']): boolean =>
  isKeywordLevelEngine(engine) && engine.engine_code === 'google_ai_overview';
