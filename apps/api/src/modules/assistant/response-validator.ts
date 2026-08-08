import { assistantTurnResultSchema, type AssistantTurnResult } from '@ai-saas/shared';
export class AssistantResponseValidator{static validate(value:unknown):AssistantTurnResult{return assistantTurnResultSchema.parse(value);}}
