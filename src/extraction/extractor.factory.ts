import { Extractor } from './schemas';
import { ClaudeExtractor } from './providers/claude.extractor';
import { MockExtractor } from './providers/mock.extractor';

export function createExtractor(): Extractor {
  if (process.env.EXTRACTOR === 'anthropic') {
    if (!process.env.ANTHROPIC_API_KEY) throw new Error('EXTRACTOR=anthropic requires ANTHROPIC_API_KEY');
    return new ClaudeExtractor(process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5', process.env.ANTHROPIC_API_KEY);
  }
  return new MockExtractor();
}
