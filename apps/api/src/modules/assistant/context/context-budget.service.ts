export type ContextTurn = { role: 'customer' | 'assistant'; content: string };

export type BoundedConversationContext = {
  summary: string | null;
  recentTurns: ContextTurn[];
  tokenEstimate: number;
};

/** Conservative character-based estimate used before a provider-specific tokenizer is available. */
function estimateTokens(value: string) {
  return Math.ceil(value.length / 4);
}

export class ContextBudgetService {
  constructor(private readonly maxTokens = 6_000, private readonly maxTurns = 12) {}

  bound(input: { summary?: string | null; recentTurns?: ContextTurn[] }): BoundedConversationContext {
    const summaryBudgetCharacters = Math.floor(this.maxTokens * 4 * 0.6);
    const summary = input.summary?.trim().slice(0, Math.min(6_000, summaryBudgetCharacters)) || null;
    const turns = (input.recentTurns || []).slice(-this.maxTurns).map((turn) => ({
      role: turn.role,
      content: turn.content.trim().slice(0, 4_000),
    }));
    let tokenEstimate = summary ? estimateTokens(summary) : 0;
    const selected: ContextTurn[] = [];
    for (let index = turns.length - 1; index >= 0; index -= 1) {
      const turn = turns[index];
      const next = estimateTokens(turn.content);
      if (tokenEstimate + next > this.maxTokens) break;
      selected.unshift(turn);
      tokenEstimate += next;
    }
    return { summary, recentTurns: selected, tokenEstimate };
  }
}
