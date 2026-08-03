import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { render,screen,waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach,vi } from 'vitest';
import { getKnowledgeIndexStatus,retryKnowledgeIndexJob } from '@/lib/tenant/client';
import { KnowledgeIndexStatus } from './knowledge-index-status';

vi.mock('@/lib/tenant/client',()=>({getKnowledgeIndexStatus:vi.fn(),retryKnowledgeIndexJob:vi.fn()}));

function renderStatus(canManage=true){ const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
  return render(<QueryClientProvider client={client}><KnowledgeIndexStatus canManage={canManage}/></QueryClientProvider>); }

describe('KnowledgeIndexStatus',()=>{
  beforeEach(()=>{vi.clearAllMocks();vi.mocked(getKnowledgeIndexStatus).mockResolvedValue({configuration:{logical_name:'tenant_knowledge',generation:2,provider:'voyage',model:'voyage-4-lite',dimension:1024,distance_metric:'Cosine',status:'active',activated_at:'2026-08-03T00:00:00Z'},summary:{indexed:4,pending:0,failed:1},jobs:[{id:'job-1',knowledge_item_id:'item-1',version_id:'version-1',job_type:'index',status:'failed',stage:'failed',progress:65,attempts:5,max_attempts:5,error_code:'INDEX_INFRASTRUCTURE_ERROR',error_message:'The vector index is temporarily unavailable.',created_at:'2026-08-03T00:00:00Z',started_at:null,completed_at:null,title:'Returns',kind:'policy',expected_point_count:null,actual_point_count:null,retryable:true,next_retry_at:null}]});vi.mocked(retryKnowledgeIndexJob).mockResolvedValue({});});
  it('shows provider metadata, counts, and retries failed jobs for managers',async()=>{const user=userEvent.setup();renderStatus();expect(await screen.findByText('voyage-4-lite')).toBeInTheDocument();expect(screen.getByText('1')).toBeInTheDocument();await user.click(screen.getByRole('button',{name:'Retry'}));await waitFor(()=>expect(vi.mocked(retryKnowledgeIndexJob).mock.calls[0]?.[0]).toBe('job-1'));});
  it('keeps failed job details read-only for non-managers',async()=>{renderStatus(false);expect(await screen.findByText('Returns')).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Retry'})).not.toBeInTheDocument();});
});
