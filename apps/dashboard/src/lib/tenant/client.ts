import { dashboardApi } from '@/lib/api/axios-client';
import type { ApiKeyFormValues, CompanySettingsFormValues, InvitationAcceptanceValues, InvitationFormValues, KnowledgeCreateValues, KnowledgeUpdateValues } from './schemas';
import type { HandoffPolicy } from '@ai-saas/shared';

export type TenantRole = 'owner' | 'admin' | 'agent' | 'viewer';
export type ApiKeyPermission = 'chat:read' | 'chat:write' | 'config:read';

export interface LeadCaptureConfig {enabled:boolean;name:{enabled:boolean;required:boolean};email:{enabled:boolean;required:boolean};phone:{enabled:boolean;required:boolean};disclosure_text:string;purpose_text:string;privacy_policy_url:string|null;version?:number}
export interface WidgetInstallation { id:string;label:string;public_key_prefix:string;allowed_origins:string[];public_config:{assistant_name:string;default_locale:string;supported_locales:string[];theme:{primary:string;foreground:string;background:string}};lead_capture:LeadCaptureConfig|null;contract_version:string;enabled:boolean;revoked_at:string|null;created_at:string;updated_at:string;rotated_at:string|null }
export interface WhatsAppConnection { id:string; provider:'meta_whatsapp'; business_account_id:string; phone_number_id:string; display_phone_number:string|null; verified_name:string|null; token_expires_at:string|null; status:'active'|'pending'|'disconnected'|'error'; webhook_verified_at:string|null; last_error_code:string|null; created_at:string; updated_at:string; has_access_token:boolean }
export async function getWhatsAppConnections(){return (await dashboardApi.get<{connections:WhatsAppConnection[]}>('/tenant/whatsapp-connections')).data.connections;}
export async function createWhatsAppConnection(input:{business_account_id:string;phone_number_id:string;access_token:string;display_phone_number?:string|null;verified_name?:string|null;token_expires_at?:string|null}){return (await dashboardApi.post<{connection:WhatsAppConnection}>('/tenant/whatsapp-connections',input)).data.connection;}
export async function updateWhatsAppConnection(id:string,input:Partial<{business_account_id:string;phone_number_id:string;access_token:string;display_phone_number:string|null;verified_name:string|null;token_expires_at:string|null;status:WhatsAppConnection['status']}>) {return (await dashboardApi.patch<{connection:WhatsAppConnection}>(`/tenant/whatsapp-connections/${encodeURIComponent(id)}`,input)).data.connection;}
export async function disconnectWhatsAppConnection(id:string){return (await dashboardApi.post<{connection:WhatsAppConnection}>(`/tenant/whatsapp-connections/${encodeURIComponent(id)}/disconnect`,{})).data.connection;}
export async function getWidgetInstallations(){return (await dashboardApi.get<{installations:WidgetInstallation[]}>('/tenant/widget-installations')).data.installations;}
export async function createWidgetInstallation(input:{label:string;allowed_origins:string[];public_config?:WidgetInstallation['public_config']}){return (await dashboardApi.post<{installation:WidgetInstallation;publishable_key:string}>('/tenant/widget-installations',input)).data;}
export async function updateWidgetInstallation(id:string,input:Partial<{label:string;allowed_origins:string[];enabled:boolean;lead_capture:LeadCaptureConfig;public_config:WidgetInstallation['public_config']}>){return (await dashboardApi.patch<{installation:WidgetInstallation}>(`/tenant/widget-installations/${encodeURIComponent(id)}`,input)).data.installation;}
export async function rotateWidgetInstallation(id:string){return (await dashboardApi.post<{installation:WidgetInstallation;publishable_key:string}>(`/tenant/widget-installations/${encodeURIComponent(id)}/rotate`)).data;}
export async function revokeWidgetInstallation(id:string){return (await dashboardApi.delete<{revoked:boolean}>(`/tenant/widget-installations/${encodeURIComponent(id)}`)).data;}
export async function configureWidgetLeadCapture(id:string,input:LeadCaptureConfig){const configuration=Object.fromEntries(Object.entries(input).filter(([key])=>key!=='version')) as Omit<LeadCaptureConfig,'version'>;return (await dashboardApi.put<{lead_capture:LeadCaptureConfig}>(`/tenant/widget-installations/${encodeURIComponent(id)}/lead-capture`,configuration)).data.lead_capture;}

export interface PlaygroundConversation { id:string;channel:'playground';locale:string;title:string;lifecycle_status:'open'|'resolved'|'archived';handling_mode:'bot_active'|'human_takeover';generation_status:'accepted'|'retrieving'|'reranking'|'generating'|'completed'|'failed';active_operation_id:string|null;last_message_at:string|null;created_at:string;updated_at:string;retention_expires_at:string;deletion_requested_at:string|null }
export interface TakeoverState {contract_version:'takeover-state-v1';operation_id:string|null;duplicate:boolean;conversation_id:string;takeover_state:'bot_active'|'handoff_requested'|'queued'|'assigned'|'human_takeover'|'resolved';state_version:number;lifecycle_status:'open'|'resolved'|'archived';handling_mode:'bot_active'|'human_takeover';handoff_status:string;assignment_id:string|null;assigned_agent_profile_id:string|null;snoozed_until:string|null;transfer_pending:boolean;reason_code:string|null;customer_status:{state:'ai_active'|'waiting_for_team'|'human_active'|'resolved';message:string;ai_responses_suppressed:boolean}}
export interface PlaygroundCitation { reference_id:string;knowledge_item_id:string;revision_id:string;chunk_id:string;label:string;source_title:string;page:number|null }
export interface PlaygroundProductCard { name:string;sku:string|null;price:string|null;sale_price:string|null;currency:string|null;availability:string|null;image_url:string|null;product_url:string|null;category:string|null;source_reference:string;buy_enabled:boolean;warnings:string[] }
export interface PlaygroundMessage { id:string;conversation_id:string;sequence_number:number;role:'customer'|'assistant'|'human'|'system_event';content:string;operation_id:string|null;status:'accepted'|'completed'|'failed';response_state:string|null;product_cards:PlaygroundProductCard[];citations:PlaygroundCitation[];fallback:Record<string,unknown>|null;usage:{provider:string|null;model:string|null;prompt_tokens:number|null;completion_tokens:number|null;total_tokens:number|null;provider_cost_usd:string|null;cost_status:string|null};safe_diagnostics:Record<string,unknown>;created_at:string }

export interface AssistantProfile {assistant_name:string;company_identity:string;tone:'professional'|'friendly'|'warm'|'concise';response_length:'short'|'balanced'|'detailed';welcome_enabled:boolean;welcome_message:string;goodbye_enabled:boolean;goodbye_message:string;default_locale:string;supported_locales:string[];language_mode:'follow_customer'|'default_locale'|'mixed';secondary_locale:string|null;mix_intensity:'light'|'balanced'|'strong';sales_objective:'assist'|'recommend'|'convert';cta_wording:string;handoff_wording:string;enabled_capabilities:Array<'knowledge_search'|'product_comparison'|'handoff_request'>}
export async function getAssistantProfile(){return (await dashboardApi.get<{profile:AssistantProfile}>('/tenant/assistant-profile')).data.profile;}
export async function updateAssistantProfile(profile:AssistantProfile){return (await dashboardApi.patch<{profile:AssistantProfile}>('/tenant/assistant-profile',profile)).data.profile;}
export interface AssistantBehaviorPolicy {mode:'hybrid'|'agent_led';greeting:'agent'|'template'|'disabled';social:'agent'|'template'|'disabled';clarification:'agent'|'template'|'disabled';no_evidence:'agent'|'template'|'disabled';handoff:'agent'|'template'|'disabled';custom_instructions:string}
export async function getAssistantBehavior(){return (await dashboardApi.get<{policy:AssistantBehaviorPolicy}>('/tenant/assistant-behavior')).data.policy;}
export interface AssistantRuntimeStatus { contract_version: 'agent-runtime-v1'; mode: 'legacy' | 'langgraph'; production_enabled: boolean; capabilities: Record<string, boolean>; limits: { max_tool_iterations: number; max_graph_steps: number; max_response_repairs: number }; rollout: string }
export async function getAssistantRuntimeStatus() { return (await dashboardApi.get<AssistantRuntimeStatus>('/tenant/assistant/runtime')).data; }
export async function updateAssistantBehavior(policy:AssistantBehaviorPolicy){return (await dashboardApi.put<{policy:AssistantBehaviorPolicy}>('/tenant/assistant-behavior',policy)).data.policy;}

export async function listPlaygroundConversations(){return (await dashboardApi.get<{conversations:PlaygroundConversation[];next_cursor:string|null}>('/tenant/conversations',{params:{limit:50}})).data;}
export async function createPlaygroundConversation(locale='en'){return (await dashboardApi.post<{conversation:PlaygroundConversation}>('/tenant/conversations',{channel:'playground',locale})).data.conversation;}
export async function getPlaygroundConversation(id:string){return (await dashboardApi.get<{conversation:PlaygroundConversation}>(`/tenant/conversations/${encodeURIComponent(id)}`)).data.conversation;}
export async function getTakeoverState(id:string){return (await dashboardApi.get<TakeoverState>(`/tenant/conversations/${encodeURIComponent(id)}/takeover-state`)).data;}
export async function returnConversationToAi(id:string,summary?:string){return (await dashboardApi.post<TakeoverState>(`/tenant/conversations/${encodeURIComponent(id)}/return-to-ai`,{operation_id:crypto.randomUUID(),...(summary?{summary}:{})})).data;}
export async function acceptAssignment(id:string){return (await dashboardApi.post<TakeoverState>(`/tenant/assignments/${encodeURIComponent(id)}/accept`,{operation_id:crypto.randomUUID()})).data;}
export async function declineAssignment(id:string){return (await dashboardApi.post<TakeoverState>(`/tenant/assignments/${encodeURIComponent(id)}/decline`,{operation_id:crypto.randomUUID(),reason_code:'other'})).data;}
export async function getPlaygroundMessages(id:string){return (await dashboardApi.get<{messages:PlaygroundMessage[];next_before_sequence:number|null}>(`/tenant/conversations/${encodeURIComponent(id)}/messages`,{params:{limit:100}})).data;}
export async function sendPlaygroundMessage(id:string,content:string){return (await dashboardApi.post<{conversation:PlaygroundConversation;messages:PlaygroundMessage[]}>(`/tenant/conversations/${encodeURIComponent(id)}/messages`,{operation_id:crypto.randomUUID(),content},{timeout:165_000})).data;}
export async function resetPlaygroundConversation(id:string){return (await dashboardApi.post<{conversation:PlaygroundConversation}>(`/tenant/conversations/${encodeURIComponent(id)}/reset`)).data.conversation;}
export async function archivePlaygroundConversation(id:string){return (await dashboardApi.post<{conversation:PlaygroundConversation}>(`/tenant/conversations/${encodeURIComponent(id)}/archive`)).data.conversation;}
export async function deletePlaygroundConversation(id:string){await dashboardApi.delete(`/tenant/conversations/${encodeURIComponent(id)}`);}

export interface TenantApiKey {
  id: string;
  key_prefix: string;
  name: string;
  permissions: ApiKeyPermission[];
  is_active: boolean;
  expires_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface CreatedTenantApiKey extends Omit<TenantApiKey, 'is_active' | 'last_used_at' | 'revoked_at'> {
  api_key: string;
}

export interface TenantMember {
  id: string;
  email: string;
  full_name: string;
  role: TenantRole;
  is_active: boolean;
  deactivated_at: string | null;
  created_at: string;
  updated_at: string;
}

export type AgentPresence = 'available' | 'busy' | 'away' | 'offline';
export interface AgentOperationalProfile extends TenantMember {
  user_id: string; configured_presence: AgentPresence; presence_reason: string | null; assignment_enabled: boolean;
  supported_languages: string[]; supported_channels: string[]; skills: string[]; departments: string[];
  working_hours: Record<string, unknown>; timezone: string; max_concurrent_conversations: number | string;
  active_conversations: number | string; heartbeat_at: string | null; heartbeat_fresh: boolean;
  effective_presence: 'available' | 'unavailable' | 'offline'; eligible: boolean;
}
export async function getMyAgentProfile() { return (await dashboardApi.get<{ profile: AgentOperationalProfile }>('/tenant/agents/me')).data.profile; }
export async function updateMyAgentPresence(presence: AgentPresence, reason?: string | null) { return (await dashboardApi.patch<{ profile: AgentOperationalProfile }>('/tenant/agents/me/presence', { presence, reason })).data.profile; }
export async function heartbeatMyAgent() { return (await dashboardApi.patch<{ profile: AgentOperationalProfile }>('/tenant/agents/me/heartbeat')).data.profile; }
export async function getAgentProfiles(page = 1, search = '') { return (await dashboardApi.get<{ agents: AgentOperationalProfile[]; page: number; limit: number; total: number }>('/tenant/agents', { params: { page, limit: 20, search } })).data; }
export async function updateAgentProfile(agentId: string, values: Record<string, unknown>) { return (await dashboardApi.patch<{ profile: AgentOperationalProfile }>(`/tenant/agents/${encodeURIComponent(agentId)}/profile`, values)).data.profile; }
export async function updateAgentPresence(agentId: string, presence: AgentPresence, reason?: string | null) { return (await dashboardApi.patch<{ profile: AgentOperationalProfile }>(`/tenant/agents/${encodeURIComponent(agentId)}/presence`, { presence, reason })).data.profile; }

export type QueuePriority = 'low' | 'normal' | 'high' | 'urgent';
export interface ConversationQueue {
  id: string; name: string; description: string | null; is_active: boolean;
  supported_channels: Array<'playground' | 'web' | 'whatsapp'>; supported_languages: string[];
  required_skills: string[]; preferred_skills: string[]; default_priority: QueuePriority;
  routing_strategy_config: { strategy?: string }; acceptance_timeout_seconds: number;
  sla_target_seconds: number | null; business_hours_ref: string | null; created_at: string; updated_at: string;
}
export interface QueueEligibility { id:string;agent_profile_id:string;is_active:boolean;priority_weight:number;user_id:string;full_name:string;email:string }
export interface ConversationQueueDetail extends ConversationQueue { agents: QueueEligibility[] }
export interface ConversationTag { id:string;name:string;normalized_name:string;color:string|null;created_at:string }
export async function getConversationQueues(){return (await dashboardApi.get<{queues:ConversationQueue[]}>('/tenant/conversation-queues')).data.queues;}
export async function getHandoffPolicy(){return (await dashboardApi.get<{policy:HandoffPolicy}>('/tenant/handoff-policy')).data.policy;}
export async function updateHandoffPolicy(policy:HandoffPolicy){return (await dashboardApi.patch<{policy:HandoffPolicy}>('/tenant/handoff-policy',policy)).data.policy;}
export async function getConversationQueue(queueId:string){return (await dashboardApi.get<{queue:ConversationQueueDetail}>(`/tenant/conversation-queues/${encodeURIComponent(queueId)}`)).data.queue;}
export async function createConversationQueue(values:Record<string,unknown>){return (await dashboardApi.post<{queue:ConversationQueue}>('/tenant/conversation-queues',values)).data.queue;}
export async function updateConversationQueue(queueId:string,values:Record<string,unknown>){return (await dashboardApi.patch<{queue:ConversationQueue}>(`/tenant/conversation-queues/${encodeURIComponent(queueId)}`,values)).data.queue;}
export async function addQueueAgent(queueId:string,agentProfileId:string){return (await dashboardApi.post(`/tenant/conversation-queues/${encodeURIComponent(queueId)}/agents`,{agent_profile_id:agentProfileId,priority_weight:1})).data;}
export async function removeQueueAgent(queueId:string,agentProfileId:string){await dashboardApi.delete(`/tenant/conversation-queues/${encodeURIComponent(queueId)}/agents/${encodeURIComponent(agentProfileId)}`);}
export interface RoutingDiagnostics { queue_id:string; strategy:string; queued_request_count:number; active_offer_count:number; eligible_agent_count:number; }
export async function getRoutingDiagnostics(queueId:string){return (await dashboardApi.get<RoutingDiagnostics>(`/tenant/conversation-queues/${encodeURIComponent(queueId)}/routing-diagnostics`)).data;}
export async function getConversationTags(){return (await dashboardApi.get<{tags:ConversationTag[]}>('/tenant/conversation-tags')).data.tags;}
export async function createConversationTag(values:{name:string;color:string|null}){return (await dashboardApi.post<{tag:ConversationTag}>('/tenant/conversation-tags',values)).data.tag;}

export interface TenantInvitation {
  id: string;
  email: string;
  role: Exclude<TenantRole, 'owner'>;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invited_by: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TenantProfile {
  id: string;
  name: string;
  domain: string;
  vertical: 'ecommerce' | 'hospitality' | 'services';
  plan_tier: string;
  monthly_message_quota: number | string;
  custom_branding: Record<string, unknown>;
  settings: Record<string, unknown>;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface TenantEntitlements {
  plan_tier: string;
  subscription_status?: 'trialing' | 'active' | 'expired' | 'canceled' | null;
  trial_started_at?: string | null;
  trial_ends_at?: string | null;
  max_users: number | string;
  max_api_keys: number | string;
  max_documents: number | string;
  storage_bytes: number | string;
  requests_per_minute: number | string;
  monthly_messages: number | string;
  features: string[] | Record<string, unknown>;
  current_users: number | string;
  current_api_keys: number | string;
  current_documents: number | string;
  current_storage_bytes: number | string;
}

export type KnowledgeKind = 'product' | 'faq' | 'policy' | 'article';
export type KnowledgeStatus = 'draft' | 'published' | 'archived';

export interface KnowledgeItem {
  id: string;
  tenant_id: string;
  kind: KnowledgeKind;
  source_type: 'manual' | 'upload' | 'connector';
  language: string;
  status: KnowledgeStatus;
  current_version: number | string;
  published_version: number | string | null;
  tags: string[];
  metadata: Record<string, unknown>;
  title: string;
  content_preview?: string;
  job_status?: 'queued' | 'processing' | 'completed' | 'failed' | null;
  job_stage?: string | null;
  job_progress?: number | string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export interface KnowledgeVersion {
  id: string;
  version: number | string;
  title: string;
  content: string;
  structured_data: Record<string, unknown>;
  created_by: string | null;
  created_at: string;
}

export interface KnowledgeJob {
  id: string;
  version_id: string | null;
  job_type: 'index' | 'delete';
  status: 'queued' | 'processing' | 'completed' | 'failed';
  stage: string;
  progress: number | string;
  attempts: number | string;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface KnowledgeIndexStatus {
  configuration: null | { logical_name: string; generation: number | string; provider: string; model: string;
    dimension: number | string; distance_metric: string; status: 'building' | 'active' | 'draining'; activated_at: string | null };
  summary: { indexed: number | string; pending: number | string; failed: number | string };
  jobs: Array<KnowledgeJob & { knowledge_item_id: string | null; title: string | null; kind: KnowledgeKind | null;
    max_attempts: number | string; expected_point_count: number | string | null; actual_point_count: number | string | null;
    retryable: boolean | null; next_retry_at: string | null }>;
}

export async function getTenantProfile() {
  return (await dashboardApi.get<{ tenant: TenantProfile }>('/tenant')).data.tenant;
}

export async function updateTenantProfile(current: TenantProfile, values: CompanySettingsFormValues) {
  return (await dashboardApi.patch<{ tenant: TenantProfile }>('/tenant', {
    name: values.name,
    domain: values.domain,
    vertical: values.vertical,
    settings: { ...current.settings, timezone: values.timezone, locale: values.locale },
  })).data.tenant;
}

export async function getTenantEntitlements() {
  return (await dashboardApi.get<{ entitlements: TenantEntitlements }>('/tenant/entitlements')).data.entitlements;
}

export async function getTenantMembers(page = 1, search = '') {
  return (await dashboardApi.get<{ members: TenantMember[]; page: number; limit: number; total: number }>('/tenant/members', {
    params: { page, limit: 20, search },
  })).data;
}

export async function updateTenantMember(memberId: string, values: { role?: TenantRole; is_active?: boolean }) {
  return (await dashboardApi.patch<{ member: TenantMember }>(`/tenant/members/${encodeURIComponent(memberId)}`, values)).data.member;
}

export async function deactivateTenantMember(memberId: string) {
  await dashboardApi.delete(`/tenant/members/${encodeURIComponent(memberId)}`);
}

export async function transferTenantOwnership(memberId: string) {
  await dashboardApi.post(`/tenant/members/${encodeURIComponent(memberId)}/transfer-ownership`);
}

export async function getTenantInvitations() {
  return (await dashboardApi.get<{ invitations: TenantInvitation[] }>('/tenant/invitations')).data.invitations;
}

export async function createTenantInvitation(values: InvitationFormValues) {
  return (await dashboardApi.post<{ invitation: TenantInvitation }>('/tenant/invitations', values)).data.invitation;
}

export async function resendTenantInvitation(invitationId: string) {
  return (await dashboardApi.post<{ invitation: TenantInvitation }>(`/tenant/invitations/${encodeURIComponent(invitationId)}/resend`)).data.invitation;
}

export async function revokeTenantInvitation(invitationId: string) {
  await dashboardApi.delete(`/tenant/invitations/${encodeURIComponent(invitationId)}`);
}

export async function acceptTenantInvitation(token: string, values: InvitationAcceptanceValues) {
  return (await dashboardApi.post<{ user: TenantMember }>('/auth/accept-invitation', {
    token, full_name: values.full_name, password: values.password,
  })).data.user;
}

export async function getTenantApiKeys() {
  return (await dashboardApi.get<{ api_keys: TenantApiKey[] }>('/tenant/api-keys')).data.api_keys;
}

export async function createTenantApiKey(values: ApiKeyFormValues) {
  return (await dashboardApi.post<CreatedTenantApiKey>('/tenant/api-keys', values)).data;
}

export async function revokeTenantApiKey(apiKeyId: string) {
  await dashboardApi.delete(`/tenant/api-keys/${encodeURIComponent(apiKeyId)}`);
}

export async function getKnowledgeItems(filters: { page?: number; search?: string; kind?: KnowledgeKind; status?: KnowledgeStatus } = {}) {
  return (await dashboardApi.get<{ items: KnowledgeItem[]; page: number; limit: number; total: number }>('/tenant/knowledge', { params: { page: filters.page || 1, limit: 20, search: filters.search || undefined, kind: filters.kind || undefined, status: filters.status || undefined } })).data;
}

export async function getKnowledgeItem(itemId: string) {
  return (await dashboardApi.get<{ item: KnowledgeItem; versions: KnowledgeVersion[]; jobs: KnowledgeJob[] }>(`/tenant/knowledge/${encodeURIComponent(itemId)}`)).data;
}

export async function createKnowledgeItem(values: KnowledgeCreateValues) {
  return (await dashboardApi.post<{ item: KnowledgeItem }>('/tenant/knowledge', values)).data.item;
}

export async function updateKnowledgeItem(itemId: string, values: KnowledgeUpdateValues) {
  return (await dashboardApi.patch<{ item: KnowledgeItem; version: KnowledgeVersion }>(`/tenant/knowledge/${encodeURIComponent(itemId)}`, values)).data;
}

export async function publishKnowledgeItem(itemId: string) {
  return (await dashboardApi.post<{ item: KnowledgeItem }>(`/tenant/knowledge/${encodeURIComponent(itemId)}/publish`)).data.item;
}

export interface BulkPublishResult {
  requested: number; published: number; already_published: number; failed: number;
  results: Array<{ item_id: string; status: 'published' | 'already_published' | 'failed'; error?: 'NOT_FOUND' | 'ARCHIVED' }>;
}
export async function bulkPublishKnowledgeItems(item_ids: string[]) {
  return (await dashboardApi.post<BulkPublishResult>('/tenant/knowledge/bulk-publish', { item_ids })).data;
}

export async function archiveKnowledgeItem(itemId: string) {
  return (await dashboardApi.post<{ item: KnowledgeItem }>(`/tenant/knowledge/${encodeURIComponent(itemId)}/archive`)).data.item;
}
export async function getKnowledgeIndexStatus() {
  return (await dashboardApi.get<KnowledgeIndexStatus>('/tenant/knowledge-index/status')).data;
}
export async function retryKnowledgeIndexJob(jobId: string) {
  return (await dashboardApi.post(`/tenant/knowledge-index/jobs/${encodeURIComponent(jobId)}/retry`)).data;
}
export async function reindexKnowledgeItem(itemId: string) {
  return (await dashboardApi.post(`/tenant/knowledge/${encodeURIComponent(itemId)}/reindex`)).data;
}

export interface RetrievalEvidence { knowledge_item_id: string; revision_id: string; document_id: string | null; chunk_id: string; chunk_type: string; content: string; title: string; source: string | null; page: number | null; heading: string | null; hierarchy: string[]; source_location: Record<string, unknown>; product: Record<string, unknown>; faq: Record<string, unknown>; semantic_score: number | null; semantic_rank: number | null; lexical_score: number | null; lexical_rank: number | null; combined_score: number; combined_rank: number; exact_match: boolean; original_hybrid_rank?: number | null; rerank_rank?: number | null; rerank_score?: number | null; final_context_rank?: number | null; selection_reason?: string | null; }
export interface RetrievalSearchResponse { generation: { generation: number | string; provider: string; model: string; dimension: number | string; distance_metric: string }; results: RetrievalEvidence[]; count: number; rerank_status?: 'completed' | 'fallback' | 'disabled'; rerank_provider?: string | null; rerank_model?: string | null; rerank_duration_ms?: number | null; fallback_reason?: string | null; }
export async function searchKnowledge(input: { query: string; limit?: number; filters?: Record<string, string>; exact_match?: boolean; strategy?: 'hybrid' | 'reranked' }) { return (await dashboardApi.post<RetrievalSearchResponse>('/tenant/retrieval/search', input)).data; }
export interface GroundedPreview { template_version: string; state: 'supported' | 'partially_supported' | 'no_evidence' | 'conflicting_evidence' | 'unsafe_product_data' | 'human_handoff'; answer: string; product_cards: Array<{ name: string; sku: string | null; price: string | null; sale_price: string | null; currency: string | null; availability: string | null; image_url: string | null; product_url: string | null; category: string | null; source_reference: string; buy_enabled: boolean; warnings: string[] }>; citations: Array<{ reference_id: string; label: string; source_title: string; page: number | null }>; fallback: { code: string; message: string; handoff: boolean } | null; handoff: boolean }
export interface GroundedPrepareResponse { contract: { template_version: string; locale: string; channel: 'web' | 'whatsapp'; state: GroundedPreview['state']; evidence_count: number }; preview: GroundedPreview }
export async function prepareGroundedResponse(input: { query: string; channel?: 'web' | 'whatsapp'; locale?: string }) { return (await dashboardApi.post<GroundedPrepareResponse>('/tenant/assistant/prepare', input)).data; }
export interface GenerationMetadata { status: 'completed' | 'skipped' | 'fallback' | 'invalid_output' | 'provider_error'; provider: string; model: string | null; route: 'primary' | 'complex' | 'fallback' | null; routing_reason: string; provider_request_id: string | null; prompt_tokens: number; completion_tokens: number; total_tokens: number; generation_latency_ms: number; end_to_end_latency_ms: number; attempts: number; fallback_model_used: boolean; reason: string | null }
export interface GroundedRespondResponse { response: GroundedPreview; generation: GenerationMetadata }
export interface UsageBreakdown { day: string; operation_type: string; provider: string; model: string | null; status: string; request_count: number | string; failure_count: number | string; fallback_count: number | string; prompt_tokens: number | string; completion_tokens: number | string; total_tokens: number | string; provider_cost_usd: string; average_latency_ms: string; actual_cost_count: number | string; estimated_cost_count: number | string; unavailable_cost_count: number | string }
export interface TenantUsageSummary { from: string; to: string; quota: { quota_limit: number | string; quota_used: number | string; budget_usd: string | null; month_cost_usd: string }; breakdown: UsageBreakdown[] }
export async function getTenantUsageSummary(from?: string, to?: string) { return (await dashboardApi.get<TenantUsageSummary>('/tenant/usage/summary', { params: { from, to } })).data; }
export async function setTenantUsageBudget(budget_usd: string | null) { return (await dashboardApi.patch<{ budget_usd: string | null }>('/tenant/usage/budget', { budget_usd })).data; }
export interface TenantDashboardOverview {
  contract_version:'tenant-dashboard-overview-v1';generated_at:string;range:{days:7|30|90;from:string;to:string};
  summary:{conversations:number;conversation_change_percent:number|null;ai_contained:number;ai_containment_rate:number|null;active_team_members:number;online_team_members:number};
  conversation_series:Array<{day:string;conversations:number;ai_contained:number}>;
  channels:Array<{channel:'playground'|'web'|'whatsapp';count:number;percentage:number}>;
  recent_conversations:Array<{id:string;customer_name:string;title:string;channel:'playground'|'web'|'whatsapp';status:'resolved'|'human_active'|'waiting_for_team'|'human_assisted'|'ai_active';last_activity_at:string|null}>;
  security:{score:number;checks:Array<{key:string;label:string;complete:boolean}>};
}
export async function getTenantDashboardOverview(days:7|30|90=7){return (await dashboardApi.get<TenantDashboardOverview>('/tenant/dashboard/overview',{params:{days}})).data;}
export interface AnalyticsLatency { sample_count:number;average_ms:number|null;p50_ms:number|null;p90_ms:number|null;p95_ms:number|null }
export interface OperationalAnalyticsOverview { contract_version:'operational-analytics-v1';range:{from:string;to:string;timezone:string};episodes:{total:number;completed:number;in_progress:number;unknown:number};sla:{queue_wait:AnalyticsLatency;agent_first_response:AnalyticsLatency;total_human_first_response:AnalyticsLatency;subsequent_human_response:AnalyticsLatency;resolution_by_outcome:Record<string,AnalyticsLatency>;current_waiting_count:number;oldest_waiting_age_ms:number|null;breached_count:number;at_risk_count:number;target_configured_count:number;target_unavailable_count:number};takeover:{conversation_count:number;handoff_request_count:number;handoff_request_rate:number|null;human_takeover_rate:number|null;accepted_assignment_count:number;offer_timeout_count:number;decline_count:number;claim_count:number;reassignment_count:number;transfer_count:number;supervisor_intervention_count:number;return_to_ai_count:number;reopen_count:number};containment:{eligible_completed:number;ai_contained:number;human_assisted:number;unknown_or_in_progress:number;rate:number|null};cost:{actual_usd:string;estimated_usd:string;unavailable_count:number;not_applicable_count:number} }
export async function getOperationalAnalyticsOverview(days=30,timezone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'){const to=new Date(),from=new Date(to.getTime()-days*86400000);return (await dashboardApi.get<OperationalAnalyticsOverview>('/tenant/operational-analytics/overview',{params:{from:from.toISOString(),to:to.toISOString(),timezone}})).data;}
export async function generateGroundedResponse(input: { query: string; operation_id?: string; channel?: 'web' | 'whatsapp'; locale?: string }) { return (await dashboardApi.post<GroundedRespondResponse>('/tenant/assistant/respond', { ...input, operation_id: input.operation_id || crypto.randomUUID() }, { timeout: 135_000 })).data; }

export async function initiateDocumentUpload(input: { filename: string; mime_type: string; size_bytes: number; checksum_sha256: string; import_kind: 'catalog' | 'faq' | 'document' }) {
  return (await dashboardApi.post<{ document: { id: string; status: string; mime_type: string }; upload_url: string | null; idempotent: boolean }>('/tenant/documents/upload-init', input)).data;
}
export async function completeDocumentUpload(document_id: string) {
  return (await dashboardApi.post<{ document: { id: string; status: string }; job: { status: string; stage: string; progress: number } }>('/tenant/documents/upload-complete', { document_id })).data;
}

export type CatalogField = 'name' | 'sku' | 'brand' | 'price' | 'sale_price' | 'currency' | 'stock_quantity' | 'availability' | 'description' | 'category' | 'image_url' | 'product_url';
export type CatalogImportStatus = 'awaiting_review' | 'confirmed' | 'cancelled' | 'failed';
export type CatalogRowStatus = 'valid' | 'warning' | 'rejected';
export interface CatalogImportSummary {
  id: string | null; job_id?: string; filename: string; status: CatalogImportStatus | null;
  job_status: string; job_stage: string; job_progress: number | string; error_code?: string | null; error_message?: string | null;
  valid_row_count: number | string | null; warning_row_count: number | string | null; invalid_row_count: number | string | null;
  created_at: string; updated_at: string;
}
export interface CatalogImportDetail extends CatalogImportSummary {
  headers: string[]; column_mapping: Record<string, CatalogField>; mapping_confidence: Record<string, number>;
  unmapped_columns: string[]; ambiguous_columns: Array<{ column: string; candidates: Array<{ field: CatalogField; confidence: number }> }>;
  encoding: string; delimiter: string; newline_style: string; warnings: Array<{ code: string; message: string }>;
}
export interface CatalogImportRow {
  id: string; source_row_number: number; source_identity: string; safe_preview: Record<string, string>;
  corrections: Partial<Record<CatalogField, string | number>>; validation_status: CatalogRowStatus;
  errors: Array<{ field: string; code: string; message: string }>; warnings: Array<{ field?: string; code: string; message: string }>;
}
export async function getCatalogImports() { return (await dashboardApi.get<{ imports: CatalogImportSummary[]; total: number }>('/tenant/catalog-imports')).data; }
export async function getCatalogImport(importId: string, status?: CatalogRowStatus, page = 1) { return (await dashboardApi.get<{ import: CatalogImportDetail; rows: CatalogImportRow[]; total: number; page: number; limit: number }>(`/tenant/catalog-imports/${encodeURIComponent(importId)}`, { params: { status, page, limit: 50 } })).data; }
export async function updateCatalogMapping(importId: string, column_mapping: Record<string, CatalogField | null>) { return (await dashboardApi.patch(`/tenant/catalog-imports/${encodeURIComponent(importId)}/mapping`, { column_mapping })).data; }
export async function correctCatalogRow(importId: string, rowId: string, values: Partial<Record<CatalogField, string | number>>) { return (await dashboardApi.patch(`/tenant/catalog-imports/${encodeURIComponent(importId)}/rows/${encodeURIComponent(rowId)}`, { values })).data; }
export async function confirmCatalogImport(importId: string) { return (await dashboardApi.post(`/tenant/catalog-imports/${encodeURIComponent(importId)}/confirm`)).data; }
export async function cancelCatalogImport(importId: string) { return (await dashboardApi.post(`/tenant/catalog-imports/${encodeURIComponent(importId)}/cancel`)).data; }

export type FaqField = 'question' | 'answer' | 'category' | 'tags';
export type FaqImportStatus = 'awaiting_review' | 'confirmed' | 'cancelled' | 'failed';
export type FaqPairStatus = 'valid' | 'warning' | 'rejected';
export interface FaqImportSummary {
  id: string | null; job_id: string; filename: string; status: FaqImportStatus | null;
  job_status: string; job_stage: string; job_progress: number | string; error_code?: string | null; error_message?: string | null;
  valid_pair_count: number | string | null; warning_pair_count: number | string | null; invalid_pair_count: number | string | null;
  created_at: string; updated_at: string;
}
export interface FaqImportDetail extends FaqImportSummary {
  source_format: 'csv' | 'qa_text' | 'headings'; headers: string[]; column_mapping: Record<string, FaqField>;
  mapping_confidence: Record<string, number>; unmapped_columns: string[];
  ambiguous_columns: Array<{ column: string; candidates: Array<{ field: FaqField; confidence: number }> }>;
  encoding: string; delimiter: string | null; newline_style: string; warnings: Array<{ code: string; message: string }>;
  blocking_pair_count: number | string; unresolved_flag_count: number | string;
}
export interface FaqImportPair {
  id: string; source_pair_number: number; source_identity: string;
  safe_preview: { question: string; answer: string; category: string; tags: string[] };
  corrections: Partial<Record<FaqField, string | string[]>>; validation_status: FaqPairStatus;
  errors: Array<{ field: string; code: string; message: string }>;
  warnings: Array<{ field?: string; code: string; message: string } | string>;
  duplicate_of: number | null; conflict_with: number | null; review_decision: 'pending' | 'include' | 'exclude'; confidence: number | string;
}
export async function getFaqImports() { return (await dashboardApi.get<{ imports: FaqImportSummary[]; total: number }>('/tenant/faq-imports')).data; }
export async function getFaqImport(importId: string, filters: { status?: FaqPairStatus; flag?: 'duplicate' | 'conflict'; search?: string; page?: number } = {}) { return (await dashboardApi.get<{ import: FaqImportDetail; pairs: FaqImportPair[]; total: number; page: number; limit: number }>(`/tenant/faq-imports/${encodeURIComponent(importId)}`, { params: { ...filters, limit: 25 } })).data; }
export async function updateFaqMapping(importId: string, column_mapping: Record<string, FaqField | null>) { return (await dashboardApi.patch(`/tenant/faq-imports/${encodeURIComponent(importId)}/mapping`, { column_mapping })).data; }
export async function correctFaqPair(importId: string, pairId: string, values: Partial<Record<FaqField, string | string[]>>) { return (await dashboardApi.patch(`/tenant/faq-imports/${encodeURIComponent(importId)}/pairs/${encodeURIComponent(pairId)}`, { values })).data; }
export async function decideFaqPair(importId: string, pairId: string, decision: 'include' | 'exclude') { return (await dashboardApi.patch(`/tenant/faq-imports/${encodeURIComponent(importId)}/pairs/${encodeURIComponent(pairId)}/decision`, { decision })).data; }
export async function confirmFaqImport(importId: string) { return (await dashboardApi.post(`/tenant/faq-imports/${encodeURIComponent(importId)}/confirm`)).data; }
export async function publishFaqImport(importId: string) { return (await dashboardApi.post<BulkPublishResult>(`/tenant/faq-imports/${encodeURIComponent(importId)}/publish`)).data; }
export async function cancelFaqImport(importId: string) { return (await dashboardApi.post(`/tenant/faq-imports/${encodeURIComponent(importId)}/cancel`)).data; }

export interface DocumentImportSummary {
  id: string | null; job_id: string; document_id: string; filename: string; file_extension: string; mime_type: string;
  status: 'awaiting_review' | 'confirmed' | 'cancelled' | 'failed' | null; source_format: 'pdf' | 'docx' | 'txt' | 'markdown' | null;
  title: string | null; knowledge_kind: 'article' | 'policy' | null; parser_version: string | null;
  job_status: string; job_stage: string; job_progress: number | string; attempts: number | string;
  error_code: string | null; error_message: string | null; valid_chunk_count: number | string | null;
  warning_chunk_count: number | string | null; excluded_chunk_count: number | string | null; created_at: string; updated_at: string;
}
export interface DocumentImportDetail extends DocumentImportSummary {
  language: string; tags: string[]; warnings: string[]; source_metadata: Record<string, unknown>; blocking_chunk_count: number | string;
}
export interface DocumentImportChunk {
  id: string; deterministic_chunk_id: string; chunk_index: number | string; chunk_type: string; content: string;
  corrected_content: string | null; page_number: number | string | null; block_index: number | string;
  heading_title: string | null; parent_heading: string | null; hierarchy_path: string[];
  source_location: Record<string, unknown>; parser_metadata: Record<string, unknown>; estimated_tokens: number | string;
  warnings: string[]; review_status: 'valid' | 'warning' | 'rejected'; review_decision: 'include' | 'exclude';
}
export async function getDocumentImports() { return (await dashboardApi.get<{ imports: DocumentImportSummary[]; total: number }>('/tenant/document-imports')).data; }
export async function getDocumentImport(importId: string, filters: { status?: 'valid' | 'warning' | 'rejected'; heading?: string; search?: string; page?: number } = {}) {
  return (await dashboardApi.get<{ import: DocumentImportDetail; chunks: DocumentImportChunk[]; headings: Array<{ heading_title: string; first_chunk: number }>; total: number; page: number; limit: number }>(`/tenant/document-imports/${encodeURIComponent(importId)}`, { params: { ...filters, limit: 25 } })).data;
}
export async function updateDocumentImportMetadata(importId: string, values: { title?: string; knowledge_kind?: 'article' | 'policy'; language?: string; tags?: string[] }) { return (await dashboardApi.patch(`/tenant/document-imports/${encodeURIComponent(importId)}/metadata`, values)).data; }
export async function correctDocumentChunk(importId: string, chunkId: string, content: string) { return (await dashboardApi.patch(`/tenant/document-imports/${encodeURIComponent(importId)}/chunks/${encodeURIComponent(chunkId)}`, { content })).data; }
export async function decideDocumentChunk(importId: string, chunkId: string, decision: 'include' | 'exclude') { return (await dashboardApi.patch(`/tenant/document-imports/${encodeURIComponent(importId)}/chunks/${encodeURIComponent(chunkId)}/decision`, { decision })).data; }
export async function confirmDocumentImport(importId: string) { return (await dashboardApi.post(`/tenant/document-imports/${encodeURIComponent(importId)}/confirm`)).data; }
export async function cancelDocumentImport(importId: string) { return (await dashboardApi.post(`/tenant/document-imports/${encodeURIComponent(importId)}/cancel`)).data; }
export async function retryDocumentImport(jobId: string) { return (await dashboardApi.post(`/tenant/document-import-jobs/${encodeURIComponent(jobId)}/retry`)).data; }
export async function cancelDocumentImportJob(jobId: string) { return (await dashboardApi.post(`/tenant/document-import-jobs/${encodeURIComponent(jobId)}/cancel`)).data; }

// --- Commerce & Multimodal Orders ---
export interface BankSlipVerificationItem {
  id: string;
  order_id: string | null;
  media_attachment_id: string;
  bank_name: string;
  transaction_reference: string;
  recipient_account_masked: string | null;
  amount: number | string;
  currency: string;
  verification_status: string;
  confidence: number | string;
  transferred_at: string | null;
  created_at: string;
  order_number?: string;
  order_total?: number | string;
  shipping_name?: string;
  media_processing_status?: 'queued' | 'processing' | 'completed' | 'failed';
}

export interface CommerceOrderItem {
  sku: string;
  name: string;
  quantity: number;
  product_id?: string;
  price?: number | string;
  total?: number | string;
  unit_price?: number | string;
  total_price?: number | string;
}

export interface CommerceOrderDetail {
  id: string;
  tenant_id: string;
  conversation_id: string;
  order_number: string;
  status: string;
  payment_method: string;
  subtotal: number | string;
  delivery_fee: number | string;
  total_amount: number | string;
  currency: string;
  shipping_name: string | null;
  shipping_phone: string | null;
  shipping_address: string | null;
  shipping_city: string | null;
  shipping_district: string | null;
  items: CommerceOrderItem[];
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  bank_slips?: BankSlipVerificationItem[];
}

export interface TenantBankAccountItem {
  id: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  branch_name: string | null;
  is_active: boolean;
  created_at: string;
}

export async function getCommerceOrders(filters: { status?: string; limit?: number; offset?: number } = {}) {
  return (await dashboardApi.get<{ orders: CommerceOrderDetail[]; total: number }>('/tenant/commerce/orders', { params: filters })).data;
}

export async function getCommerceOrder(id: string) {
  return (await dashboardApi.get<{ order: CommerceOrderDetail }>(`/tenant/commerce/orders/${encodeURIComponent(id)}`)).data.order;
}

export async function approveCommercePayment(id: string, body: { notes?: string; verifiedAmount?: number; transactionReference?: string } = {}) {
  return (await dashboardApi.post<{ order: CommerceOrderDetail }>(`/tenant/commerce/orders/${encodeURIComponent(id)}/approve-payment`, body)).data.order;
}

export async function rejectCommercePayment(id: string, body: { reason: string }) {
  return (await dashboardApi.post<{ order: CommerceOrderDetail }>(`/tenant/commerce/orders/${encodeURIComponent(id)}/reject-payment`, body)).data.order;
}

export async function dispatchCommerceOrder(id: string, body: { trackingNumber?: string; courierName?: string } = {}) {
  return (await dashboardApi.post<{ order: CommerceOrderDetail }>(`/tenant/commerce/orders/${encodeURIComponent(id)}/dispatch`, body)).data.order;
}

export async function deliverCommerceOrder(id: string) {
  return (await dashboardApi.post<{ order: CommerceOrderDetail }>(`/tenant/commerce/orders/${encodeURIComponent(id)}/deliver`, {})).data.order;
}

export async function cancelCommerceOrder(id: string, body: { reason?: string } = {}) {
  return (await dashboardApi.post<{ order: CommerceOrderDetail }>(`/tenant/commerce/orders/${encodeURIComponent(id)}/cancel`, body)).data.order;
}

export async function getTenantBankAccounts() {
  return (await dashboardApi.get<{ bank_accounts: TenantBankAccountItem[] }>('/tenant/commerce/bank-accounts')).data.bank_accounts;
}

export async function createTenantBankAccount(input: { bank_name: string; account_number: string; account_name: string; branch_name?: string | null }) {
  return (await dashboardApi.post<{ bank_account: TenantBankAccountItem }>('/tenant/commerce/bank-accounts', input)).data.bank_account;
}

export async function deleteTenantBankAccount(id: string) {
  return (await dashboardApi.delete(`/tenant/commerce/bank-accounts/${encodeURIComponent(id)}`)).data;
}

export async function getBankSlips(limit = 50) {
  return (await dashboardApi.get<{ slips: BankSlipVerificationItem[] }>('/tenant/commerce/slips', { params: { limit } })).data.slips;
}
export async function retryCommerceMedia(attachmentId: string) {
  return (await dashboardApi.post<{ job: { id: string; status: string } }>(`/tenant/commerce/media/${encodeURIComponent(attachmentId)}`, {})).data.job;
}

export interface TenantProductItem {
  id: string;
  name: string;
  sku: string;
  brand: string | null;
  price: number;
  sale_price: number | null;
  currency: string;
  stock_quantity: number;
  availability: 'in_stock' | 'out_of_stock' | 'low_stock' | 'preorder';
  category: string | null;
  description: string | null;
  image_url: string | null;
  media_asset_id: string | null;
  product_url: string | null;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface CustomCheckoutFieldItem {
  id: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'date';
  options?: string[];
  required: boolean;
  placeholder?: string;
}

export interface TenantCommerceSettingsData {
  tenant_id: string;
  currency: string;
  enabled_payment_methods: Array<'bank_transfer' | 'cod' | 'online'>;
  required_checkout_fields: string[];
  custom_checkout_fields: CustomCheckoutFieldItem[];
  delivery_fee_colombo: number;
  delivery_fee_outstation: number;
  free_delivery_threshold: number | null;
  delivery_coverage: 'islandwide' | 'colombo_only' | 'custom';
  high_value_threshold: number;
  special_instructions: string | null;
  created_at: string;
  updated_at: string;
}

export interface TenantMediaAssetItem {
  id: string;
  tenant_id: string;
  file_name: string;
  file_size_bytes: number;
  mime_type: string;
  storage_path: string;
  public_url: string;
  asset_kind: 'product' | 'faq' | 'document' | 'general';
  metadata: Record<string, unknown>;
  created_at: string;
}

export async function getCommerceProducts(filters: { search?: string; category?: string; limit?: number; offset?: number } = {}) {
  return (await dashboardApi.get<{ products: TenantProductItem[]; total: number; limit: number; offset: number }>('/tenant/commerce/products', { params: filters })).data;
}

export async function getCommerceProduct(id: string) {
  return (await dashboardApi.get<{ product: TenantProductItem }>(`/tenant/commerce/products/${encodeURIComponent(id)}`)).data.product;
}

export async function createCommerceProduct(input: Partial<TenantProductItem> & { name: string; sku: string; price: number }) {
  return (await dashboardApi.post<{ product: TenantProductItem }>('/tenant/commerce/products', input)).data.product;
}

export async function updateCommerceProduct(id: string, input: Partial<TenantProductItem>) {
  return (await dashboardApi.put<{ product: TenantProductItem }>(`/tenant/commerce/products/${encodeURIComponent(id)}`, input)).data.product;
}

export async function deleteCommerceProduct(id: string) {
  await dashboardApi.delete(`/tenant/commerce/products/${encodeURIComponent(id)}`);
}

export async function uploadCommerceMedia(input: { fileName: string; base64Data: string; mimeType: string; assetKind?: string }) {
  return (await dashboardApi.post<{ asset: TenantMediaAssetItem }>('/tenant/commerce/media/upload', input)).data.asset;
}

export async function getCommerceSettings() {
  return (await dashboardApi.get<{ settings: TenantCommerceSettingsData }>('/tenant/commerce/settings')).data.settings;
}

export async function updateCommerceSettings(input: Partial<TenantCommerceSettingsData>) {
  return (await dashboardApi.put<{ settings: TenantCommerceSettingsData }>('/tenant/commerce/settings', input)).data.settings;
}

