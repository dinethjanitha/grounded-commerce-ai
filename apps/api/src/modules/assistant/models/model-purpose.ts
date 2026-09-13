export const agentModelPurpose = {
  planning: 'planning',
  conversation: 'conversation',
  groundedComposition: 'grounded_composition',
  repair: 'repair',
} as const;

export type AgentModelPurpose = (typeof agentModelPurpose)[keyof typeof agentModelPurpose];
