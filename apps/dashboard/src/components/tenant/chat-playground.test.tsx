import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { render,screen } from '@testing-library/react';
import { beforeEach,vi } from 'vitest';
import { ChatPlayground } from './chat-playground';
import { getPlaygroundConversation,getPlaygroundMessages,getTakeoverState,listPlaygroundConversations } from '@/lib/tenant/client';

vi.mock('@/lib/tenant/client',()=>({
  listPlaygroundConversations:vi.fn(),getPlaygroundConversation:vi.fn(),getPlaygroundMessages:vi.fn(),getTakeoverState:vi.fn(),
  createPlaygroundConversation:vi.fn(),sendPlaygroundMessage:vi.fn(),resetPlaygroundConversation:vi.fn(),archivePlaygroundConversation:vi.fn(),deletePlaygroundConversation:vi.fn(),
}));
const conversation={id:'11111111-1111-4111-8111-111111111111',channel:'playground' as const,locale:'en',title:'Product question',lifecycle_status:'open' as const,handling_mode:'bot_active' as const,generation_status:'completed' as const,active_operation_id:null,last_message_at:'2026-08-07T00:00:00.000Z',created_at:'2026-08-07T00:00:00.000Z',updated_at:'2026-08-07T00:00:00.000Z',retention_expires_at:'2026-11-05T00:00:00.000Z',deletion_requested_at:null};
function renderPlayground(canChat=false){const client=new QueryClient({defaultOptions:{queries:{retry:false}}});return render(<QueryClientProvider client={client}><ChatPlayground canChat={canChat} canDelete={false}/></QueryClientProvider>)}

describe('ChatPlayground',()=>{
  beforeEach(()=>{vi.clearAllMocks();vi.mocked(listPlaygroundConversations).mockResolvedValue({conversations:[conversation],next_cursor:null});vi.mocked(getPlaygroundConversation).mockResolvedValue(conversation);vi.mocked(getTakeoverState).mockResolvedValue({contract_version:'takeover-state-v1',operation_id:null,duplicate:false,conversation_id:conversation.id,takeover_state:'bot_active',state_version:0,lifecycle_status:'open',handling_mode:'bot_active',handoff_status:'none',assignment_id:null,assigned_agent_profile_id:null,snoozed_until:null,transfer_pending:false,reason_code:null,customer_status:{state:'ai_active',message:'AI assistance is active.',ai_responses_suppressed:false}});vi.mocked(getPlaygroundMessages).mockResolvedValue({messages:[{id:'22222222-2222-4222-8222-222222222222',conversation_id:conversation.id,sequence_number:1,role:'assistant',content:'<img src=x onerror=alert(1)>',operation_id:null,status:'completed',response_state:'supported',product_cards:[],citations:[],fallback:null,usage:{provider:'deterministic',model:'deterministic-grounded-v1',prompt_tokens:0,completion_tokens:0,total_tokens:0,provider_cost_usd:'0.000000000000',cost_status:'not_applicable'},safe_diagnostics:{status:'completed'},created_at:'2026-08-07T00:00:00.000Z'}],next_before_sequence:null});});
  it('renders transcript content as text and keeps viewer actions read-only',async()=>{const {container}=renderPlayground(false);expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();expect(container.querySelector('img')).toBeNull();expect(screen.getByLabelText('Message')).toBeDisabled();expect(screen.getByLabelText('New conversation')).toBeDisabled();const list=screen.getByLabelText('Conversation list');expect(list).toHaveClass('overflow-y-auto','min-h-0');const thread=screen.getByLabelText('Conversation thread');expect(thread).toHaveClass('min-h-0','flex-col');});
});
