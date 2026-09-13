import { agentRuntimeModeSchema, type AgentRuntimeMode } from '@ai-saas/shared';
import { runLangGraphAgent } from '../agent-runtime.js';
import type { AgentRuntimeInput, AgentRuntimeOptions, AgentRuntimeResult } from '../domain/agent-types.js';

export type AgentRuntimeExecutor = (input: AgentRuntimeInput, options?: AgentRuntimeOptions) => Promise<AgentRuntimeResult>;

/** Compatibility façade for the existing graph. It does not switch traffic or alter legacy behavior. */
export class AgentRuntimeService {
  constructor(private readonly executor: AgentRuntimeExecutor = runLangGraphAgent) {}

  mode(value: unknown): AgentRuntimeMode {
    return agentRuntimeModeSchema.parse(value);
  }

  execute(input: AgentRuntimeInput, options?: AgentRuntimeOptions) {
    return this.executor(input, options);
  }
}
