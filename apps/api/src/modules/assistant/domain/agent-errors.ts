export class AgentRuntimeError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode = 500,
    public readonly retryable = false,
  ) {
    super(code);
    this.name = 'AgentRuntimeError';
  }
}

export const AGENT_RUNTIME_ERROR_CODES = {
  invalidInput: 'AGENT_INPUT_INVALID',
  budgetExceeded: 'AGENT_BUDGET_EXCEEDED',
  toolNotAllowed: 'AGENT_TOOL_NOT_ALLOWED',
  iterationLimit: 'AGENT_ITERATION_LIMIT',
  responseRejected: 'AGENT_RESPONSE_REJECTED',
} as const;
