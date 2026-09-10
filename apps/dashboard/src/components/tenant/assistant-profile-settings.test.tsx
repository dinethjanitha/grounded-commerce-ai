import { QueryClient,QueryClientProvider } from '@tanstack/react-query';
import { render,screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach,vi } from 'vitest';
import { AssistantProfileSettings } from './assistant-profile-settings';
import { getAssistantProfile,updateAssistantProfile,type AssistantProfile } from '@/lib/tenant/client';

vi.mock('@/lib/tenant/client',()=>({getAssistantProfile:vi.fn(),updateAssistantProfile:vi.fn()}));
const profile:AssistantProfile={assistant_name:'Store assistant',company_identity:'Example Store',tone:'friendly',response_length:'balanced',welcome_enabled:true,welcome_message:'Hello!',goodbye_enabled:true,goodbye_message:'Goodbye.',default_locale:'en',supported_locales:['en','si-Latn'],language_mode:'follow_customer',secondary_locale:null,mix_intensity:'light',sales_objective:'assist',cta_wording:'View this option',handoff_wording:'I can request help. No one is assigned yet.',enabled_capabilities:['knowledge_search','product_comparison','handoff_request']};
function view(canManage:boolean){const query=new QueryClient({defaultOptions:{queries:{retry:false}}});return render(<QueryClientProvider client={query}><AssistantProfileSettings canManage={canManage}/></QueryClientProvider>);}
describe('AssistantProfileSettings',()=>{
  beforeEach(()=>{vi.clearAllMocks();vi.mocked(getAssistantProfile).mockResolvedValue(profile);vi.mocked(updateAssistantProfile).mockResolvedValue(profile);});
  it('keeps assistant configuration read-only for agents and viewers',async()=>{view(false);expect(await screen.findByDisplayValue('Store assistant')).toBeDisabled();expect(screen.queryByRole('button',{name:/save profile/i})).toBeNull();});
  it('allows an owner or admin to save structured settings only',async()=>{const user=userEvent.setup();view(true);const input=await screen.findByDisplayValue('Store assistant');await user.clear(input);await user.type(input,'Sales assistant');await user.click(screen.getByRole('button',{name:/save profile/i}));expect(vi.mocked(updateAssistantProfile).mock.calls[0]?.[0]).toEqual(expect.objectContaining({assistant_name:'Sales assistant',tone:'friendly'}));});
  it('submits a tenant-controlled natural language mix',async()=>{const user=userEvent.setup();view(true);await screen.findByDisplayValue('Store assistant');await user.selectOptions(screen.getByLabelText('Response language behavior'),'mixed');await user.selectOptions(screen.getByLabelText('Secondary mixed language'),'si-Latn');await user.selectOptions(screen.getByLabelText('Language mix'),'balanced');await user.click(screen.getByRole('button',{name:/save profile/i}));expect(vi.mocked(updateAssistantProfile).mock.calls[0]?.[0]).toEqual(expect.objectContaining({language_mode:'mixed',secondary_locale:'si-Latn',mix_intensity:'balanced'}));});
});
