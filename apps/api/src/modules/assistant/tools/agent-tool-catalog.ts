import { agentToolDefinitionSchema, type AgentToolDefinition } from '@ai-saas/shared';
import type { AgentExecutionContext } from '../domain/agent-types.js';

export type AgentToolHandler = (input: Record<string, unknown>, context: AgentExecutionContext) => Promise<Record<string, unknown>>;

export type RegisteredAgentTool = {
  definition: AgentToolDefinition;
  execute: AgentToolHandler;
};

/** Registry metadata only. Existing ToolRegistry remains the active executor until the v2 graph is enabled. */
export class AgentToolCatalog {
  private readonly tools = new Map<string, RegisteredAgentTool>();

  register(tool: RegisteredAgentTool) {
    const definition = agentToolDefinitionSchema.parse(tool.definition);
    if (this.tools.has(definition.name)) throw new Error(`AGENT_TOOL_DUPLICATE:${definition.name}`);
    this.tools.set(definition.name, { ...tool, definition });
    return this;
  }

  get(name: AgentToolDefinition['name']) {
    return this.tools.get(name) || null;
  }

  list() {
    return [...this.tools.values()].map((tool) => tool.definition);
  }
}
