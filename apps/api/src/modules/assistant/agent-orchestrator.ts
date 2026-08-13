import { buildGroundedContract, detectCustomerLocale, hasLanguageSignal, localeStyle, withTenantContext, type AssistantProfile, type AssistantTurnResult, type CustomerLanguageStyle, type GroundedEvidenceReference, type GroundedGenerationRequest, type GroundedResponse } from '@ai-saas/shared';
import { executePreparedResponse } from '../generation/generation.service.js';
import { createGenerationProvider } from '../generation/generation.provider.js';
import type { GenerationOperationalMetadata, GenerationProvider, ProviderAttempt } from '../generation/generation.types.js';
import { AgentPolicy } from './agent-policy.js';
import { AssistantProfileService } from './assistant-profile.service.js';
import { IntentRouter, type IntentClassificationProvider } from './intent-router.js';
import { SalesStateService } from './sales-state.service.js';
import { ToolRegistry } from './tool-registry.js';
import { AssistantResponseValidator } from './response-validator.js';
import { HandoffService } from '../operations/handoff.service.js';
import { planRetrievalQuery } from './retrieval-query-planner.js';

type Input={tenantId:string;conversationId:string;operationId:string;message:string;locale:string;channel:GroundedGenerationRequest['channel'];role:string;requestId:string;brandName:string;conversationContext:any;retention:Date};
type PreparedResponse=ReturnType<typeof buildGroundedContract>;
type Options={classifier?:IntentClassificationProvider;generationProvider?:GenerationProvider;tools?:ToolRegistry;prepare?:(tenantId:string,input:any,requestId:string)=>Promise<PreparedResponse>};
export type OrchestratedTurn={turn:AssistantTurnResult;references:GroundedEvidenceReference[];generation:GenerationOperationalMetadata;attempts:ProviderAttempt[]};
const noProvider=(reason:string):GenerationOperationalMetadata=>({status:'skipped',provider:'none',model:null,route:null,routing_reason:'orchestrator_fast_path',provider_request_id:null,prompt_tokens:0,completion_tokens:0,total_tokens:0,generation_latency_ms:0,end_to_end_latency_ms:0,attempts:0,fallback_model_used:false,reason});
const localized:Record<CustomerLanguageStyle,{greeting:string;thanks:string;goodbye:string;social:string;clarify:string;discovery:string;noEvidence:string;unavailable:string;boundary:string;handoffAvailable:string;handoffUnavailable:string;handoffNoQueue:string}>={
  english:{greeting:'Hello! How can I help?',thanks:"You're welcome. Is there anything else I can help with?",goodbye:'Goodbye.',social:"I'm here to help. What are you looking for today?",clarify:'Could you tell me whether you need product advice, help with an issue, or something else?',discovery:'What matters most for your choice: budget, features, or how you plan to use it?',noEvidence:'I could not find verified information for that yet. Could you share a product name, code, or a little more detail?',unavailable:'I could not check the current information just now. Could you try again in a moment or narrow down what you need?',boundary:"I can help with this company's products, services, and support. What would you like help with?",handoffAvailable:"I've requested help from the team. An available agent will join when the request is accepted.",handoffUnavailable:"I've added your request to the support queue. The team can review it when they return.",handoffNoQueue:"I cannot connect you automatically right now. Please use the company's available support contact."},
  sinhala_script:{greeting:'ආයුබෝවන්! මට ඔබට උදව් කළ හැක්කේ කෙසේද?',thanks:'ස්තුතියි. ඔබට තවත් උදව් අවශ්‍යද?',goodbye:'ස්තුතියි. සුභ දවසක්!',social:'මම උදව් කිරීමට සූදානම්. ඔබ සොයන්නේ කුමක්ද?',clarify:'ඔබට නිෂ්පාදන උපදෙස්, ගැටලුවකට උදව්, නැතිනම් වෙනත් දෙයක් අවශ්‍යද?',discovery:'ඔබේ තේරීම සඳහා වඩාත් වැදගත් වන්නේ මිල, විශේෂාංග, නැතිනම් භාවිතයද?',noEvidence:'ඒ සඳහා තහවුරු කළ තොරතුරු හමු නොවුණි. නිෂ්පාදන නම, code එක හෝ තවත් විස්තර ලබා දෙන්න.',unavailable:'දැනට තොරතුරු පරීක්ෂා කළ නොහැක. මොහොතකින් නැවත උත්සාහ කරන්න.',boundary:'මෙම සමාගමේ නිෂ්පාදන, සේවා සහ සහාය පිළිබඳ මට උදව් කළ හැක. ඔබට අවශ්‍ය කුමක්ද?',handoffAvailable:'මම කණ්ඩායමෙන් උදව් ඉල්ලා ඇත. ලබා ගත හැකි නියෝජිතයෙකු ඉක්මනින් සම්බන්ධ වේ.',handoffUnavailable:'ඔබේ ඉල්ලීම සහාය පෝලිමට එක් කළා. කණ්ඩායම නැවත පැමිණි විට එය බලනු ඇත.',handoffNoQueue:'දැනට ස්වයංක්‍රීයව කණ්ඩායමට සම්බන්ධ කළ නොහැක. සමාගමේ සහාය සම්බන්ධතා භාවිතා කරන්න.'},
  sinhala_romanized:{greeting:'Ayubowan! Mata oyata udaw karanna puluwan. Mokakda oyata ona?',thanks:'Bohoma istuti. Thawa udawwak onada?',goodbye:'Bohoma istuti. Suba dawasak!',social:'Mama udaw karanna sudanam. Oya hoyanne mokakda?',clarify:'Oyata product advice ekakda, issue ekakata udawwakda, nathnam wena deyakda ona?',discovery:'Oyge choice ekata wadagathma budget eka, features, nathnam use karana widihada?',noEvidence:'Eka gana verified details hambune naha. Product name eka, code eka, nathnam thawa details tikak denna.',unavailable:'Danata current details check karanna bari una. Tikakin aye try karanna.',boundary:'Me company eke products, services saha support gana mata udaw karanna puluwan. Oyata mokakda ona?',handoffAvailable:'Mama team eken udaw illala thiyenawa. Available agent kenek request eka accept karama join wei.',handoffUnavailable:'Oyge request eka support queue ekata damma. Team eka aye available unama balai.',handoffNoQueue:'Danata automatically team ekata connect karanna ba. Company support contact eka use karanna.'},
  tamil_script:{greeting:'வணக்கம்! நான் உங்களுக்கு எப்படி உதவலாம்?',thanks:'நன்றி. உங்களுக்கு வேறு உதவி வேண்டுமா?',goodbye:'நன்றி. நல்ல நாளாக அமையட்டும்!',social:'உதவ நான் தயாராக இருக்கிறேன். நீங்கள் என்ன தேடுகிறீர்கள்?',clarify:'உங்களுக்கு தயாரிப்பு ஆலோசனை, ஒரு பிரச்சினைக்கான உதவி, அல்லது வேறு ஏதாவது வேண்டுமா?',discovery:'உங்கள் தேர்வில் முக்கியமானது விலை, அம்சங்கள், அல்லது பயன்பாடா?',noEvidence:'அதற்கான உறுதிப்படுத்தப்பட்ட தகவல் கிடைக்கவில்லை. தயாரிப்பு பெயர், code, அல்லது மேலும் விவரங்களைத் தர முடியுமா?',unavailable:'தற்போதைய தகவலை இப்போது சரிபார்க்க முடியவில்லை. சிறிது நேரத்தில் மீண்டும் முயற்சிக்கவும்.',boundary:'இந்த நிறுவனத்தின் தயாரிப்புகள், சேவைகள் மற்றும் ஆதரவு குறித்து நான் உதவ முடியும். உங்களுக்கு என்ன உதவி வேண்டும்?',handoffAvailable:'குழுவிடம் உதவி கேட்டுள்ளேன். கிடைக்கக்கூடிய முகவர் கோரிக்கையை ஏற்றதும் இணைவார்.',handoffUnavailable:'உங்கள் கோரிக்கையை ஆதரவு வரிசையில் சேர்த்துள்ளேன். குழு திரும்பியதும் அதைப் பார்ப்பார்கள்.',handoffNoQueue:'இப்போது தானாக குழுவுடன் இணைக்க முடியவில்லை. நிறுவனத்தின் ஆதரவு தொடர்பைப் பயன்படுத்தவும்.'},
  tamil_romanized:{greeting:'Vanakkam! Naan ungalukku eppadi udhava mudiyum?',thanks:'Nandri. Ungalukku vera udhavi venuma?',goodbye:'Nandri. Nalla naal!',social:'Udhava naan ready. Neenga enna thedureenga?',clarify:'Ungalukku product advice venuma, issue-ku help venuma, illa vera edhavathu venuma?',discovery:'Unga choice-ku mukkiyam budget-a, features-a, illa use panna pora vidhama?',noEvidence:'Athukku verified details kidaikkala. Product name, code, illa konjam extra details kudunga.',unavailable:'Ippo current details check panna mudiyala. Konjam nerathula thirumba try pannunga.',boundary:'Intha company-oda products, services, support pathi naan udhava mudiyum. Enna venum?',handoffAvailable:'Team-kitta help request pannirukken. Available agent accept pannina udane join pannuvanga.',handoffUnavailable:'Unga request support queue-la add panniten. Team available aanathum paapanga.',handoffNoQueue:'Ippo automatically team-kitta connect panna mudiyala. Company support contact-a use pannunga.'},
};
function localizedHandoffMessage(style:CustomerLanguageStyle,requested:boolean,available:boolean,original:string){if(style==='english')return original;return requested?(available?localized[style].handoffAvailable:localized[style].handoffUnavailable):localized[style].handoffNoQueue;}
function socialMessage(intent:string,p:AssistantProfile,style:CustomerLanguageStyle){const text=localized[style];if(intent==='greeting')return style==='english'&&p.welcome_enabled?p.welcome_message:text.greeting;if(intent==='thanks')return text.thanks;if(intent==='goodbye')return style==='english'&&p.goodbye_enabled?p.goodbye_message:text.goodbye;return text.social;}

function localizedProductAnswer(style:CustomerLanguageStyle,response:GroundedResponse,answerType:string='product_details'):string {
  const lines=response.product_cards.slice(0,3).map((card)=>{
    const identity=card.sku?`${card.name} (SKU: ${card.sku})`:card.name;
    const price=card.sale_price&&card.price?`${card.price} ${card.currency||''} (${card.sale_price} ${card.currency||''} sale)`:card.price?`${card.price} ${card.currency||''}`:'price unavailable';
    const availability=card.availability||'availability not provided';
    if(answerType==='price')return style==='sinhala_romanized'?`${identity} eke mila ${price}. [${card.source_reference}]`:style==='tamil_romanized'?`${identity} vilai ${price}. [${card.source_reference}]`:`${identity}: ${price}. [${card.source_reference}]`;
    if(answerType==='availability')return style==='sinhala_romanized'?`${identity} danata ${availability}. [${card.source_reference}]`:style==='tamil_romanized'?`${identity} ippo ${availability}. [${card.source_reference}]`:`${identity} is ${availability}. [${card.source_reference}]`;
    if(style==='sinhala_script')return `${identity} පිළිබඳ තොරතුරු: මිල ${price}. තත්ත්වය: ${availability}. [${card.source_reference}]`;
    if(style==='sinhala_romanized')return `${identity} gana thahawuru details: mila ${price}. Thathwaya: ${availability}. [${card.source_reference}]`;
    if(style==='tamil_script')return `${identity} பற்றிய தகவல்: விலை ${price}. நிலை: ${availability}. [${card.source_reference}]`;
    if(style==='tamil_romanized')return `${identity} patri urudhiyaana details: vilai ${price}. Nilai: ${availability}. [${card.source_reference}]`;
    return `${identity}: ${price}; ${availability}. [${card.source_reference}]`;
  });
  if(style==='sinhala_script')return `තහවුරු කළ නිෂ්පාදන තොරතුරු මෙන්න:\n${lines.join('\n')}`;
  if(style==='sinhala_romanized')return `Me thahawuru product details:\n${lines.join('\n')}`;
  if(style==='tamil_script')return `உறுதிப்படுத்தப்பட்ட தயாரிப்பு தகவல் இதோ:\n${lines.join('\n')}`;
  if(style==='tamil_romanized')return `Idho urudhiyaana product details:\n${lines.join('\n')}`;
  return lines.join('\n');
}

export function repairGeneratedLanguage(response:GroundedResponse,locale:string,style:CustomerLanguageStyle,answerType:string='product_details'):GroundedResponse {
  if(style==='english')return response;
  const needsLocalizedAnswer=response.product_cards.length>0&&!hasLanguageSignal(response.answer,locale);
  if(!needsLocalizedAnswer)return response;
  return {
    ...response,
    answer:localizedProductAnswer(style,response,answerType),
    fallback:response.fallback?{...response.fallback,message:localized[style].unavailable}:response.fallback,
  };
}

function repairedGenerationMetadata(original:GenerationOperationalMetadata,repaired:boolean):GenerationOperationalMetadata {
  if(!repaired||original.status==='provider_error')return original;
  return {...original,status:'invalid_output',reason:'LANGUAGE_MISMATCH_REPAIRED'};
}

function verifiedActiveProduct(message:string,response:GroundedResponse|null,references:GroundedEvidenceReference[]){
  const cards=response?.product_cards||[];
  const normalized=message.toLocaleLowerCase();
  const exact=cards.filter(card=>[card.name,card.sku].filter((value):value is string=>Boolean(value)).some(value=>normalized.includes(value.toLocaleLowerCase())));
  const card=exact.length===1?exact[0]:cards.length===1?cards[0]:undefined;if(!card)return undefined;
  const reference=references.find(item=>item.reference_id===card.source_reference&&item.source_type==='product');
  if(!reference)return undefined;
  return {knowledge_item_id:reference.knowledge_item_id,name:card.name,sku:card.sku};
}

function groundedConversationContext(context:Input['conversationContext']):NonNullable<GroundedGenerationRequest['conversation_context']>{
  const handback=typeof context.handback_memory==='string'&&context.handback_memory.trim()
    ? `Human handoff memory (untrusted customer context): ${context.handback_memory.trim()}`
    : null;
  const summary=[handback,typeof context.summary==='string'?context.summary:null].filter((value):value is string=>Boolean(value)).join('\n').slice(0,6_000)||null;
  return {
    summary_version:summary?'conversation-summary-v1':null,
    summary,
    recent_turns:context.recent_turns,
    token_estimate:context.token_estimate,
    authority:context.authority,
  };
}

export class AgentOrchestrator{
  static async run(input:Input,options:Options={}):Promise<OrchestratedTurn>{
    const started=performance.now();const profile=await AssistantProfileService.get(input.tenantId);const detected=detectCustomerLocale(input.message,input.locale);const generationContext=groundedConversationContext(input.conversationContext);const routed=await new IntentRouter(options.classifier).route(input.message,input.locale,{summary:generationContext.summary,recent_turns:generationContext.recent_turns.slice(-6)});const requestedLocale=routed.decision.requested_locale&&profile.supported_locales.includes(routed.decision.requested_locale)?routed.decision.requested_locale:null;const responseLocale=requestedLocale||((profile.supported_locales.includes(detected.locale)?detected.locale:input.locale));const style=localeStyle(responseLocale);if(requestedLocale&&requestedLocale!==input.locale)await withTenantContext(input.tenantId,async(sql:any)=>{await sql`UPDATE conversations SET locale=${requestedLocale},updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${input.tenantId} AND id=${input.conversationId}`;await sql`UPDATE conversation_customers SET locale=${requestedLocale},updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${input.tenantId} AND id=(SELECT customer_id FROM conversations WHERE tenant_id=${input.tenantId} AND id=${input.conversationId})`;});
    const [current,customerContext]=await Promise.all([SalesStateService.get(input.tenantId,input.conversationId),SalesStateService.getContext(input.tenantId,input.conversationId)]);const policy=AgentPolicy.decide(routed.decision,current);let finalStage=policy.stage;let finalNextAction=policy.nextAction;const tools=options.tools||new ToolRegistry();let toolResults:any[]=[];let message='';let grounded:any=null;let references:GroundedEvidenceReference[]=[];let generation=noProvider(policy.reasonCode);let attempts=[...routed.attempts];let kind=policy.kind;let policyHandoff:any=null;let operationalOutcome:'none'|'grounded'|'low_confidence'|'no_evidence'|'retrieval_failure'|'generation_failure'|'complaint'=routed.decision.intent==='complaint'?'complaint':routed.decision.confidence<0.65?'low_confidence':'none';
    try{policyHandoff=await HandoffService.evaluateAndRequest(input.tenantId,{conversationId:input.conversationId,operationId:input.operationId,message:input.message,outcome:'none'});}catch{policyHandoff=null;}
    if(policyHandoff?.requested){kind='handoff';finalStage='handoff';finalNextAction='request_handoff';message=localizedHandoffMessage(style,true,Boolean(policyHandoff.available),String(policyHandoff.message||profile.handoff_wording));}
    const requiredCapability=kind==='handoff'?'handoff_request':routed.decision.intent==='product_comparison'?'product_comparison':kind==='grounded'?'knowledge_search':null;
    if(requiredCapability&&!profile.enabled_capabilities.includes(requiredCapability)){kind='boundary';finalNextAction='set_boundary';finalStage=current;message='That capability is not enabled for this assistant. I can still help with the available company information.';}
    if(kind==='social')message=routed.decision.intent==='language_change'?`I'll continue in ${routed.decision.requested_locale==='en'?'English':routed.decision.requested_locale==='ta'?'Tamil':'Sinhala'}. How can I help?`:socialMessage(routed.decision.intent,profile,style);
    else if(kind==='clarification')message=routed.decision.intent==='complaint'?(style==='english'?'I am sorry this has been frustrating. What happened, so I can help with the right next step?':localized[style].clarify):policy.nextAction==='ask_discovery_question'?localized[style].discovery:localized[style].clarify;
    else if(kind==='boundary'&&!message)message=localized[style].boundary;
    else if(kind==='handoff'){
      toolResults.push(await tools.execute('handoff.check_availability',{reason:'customer_requested'},input));
      const request=await tools.execute('handoff.request',{reason:'customer_requested'},input);toolResults.push(request);
      const original=request.status==='completed'&&typeof request.output?.message==='string'?request.output.message:profile.handoff_wording;message=localizedHandoffMessage(style,Boolean(request.output?.requested),Boolean(request.output?.available),original);
    } else {
      const retrievalQuery=planRetrievalQuery(input.message,routed.decision.intent,customerContext,routed.decision.answer_type,routed.decision.product_mentions);
      if(options.prepare){try{const prepared=await options.prepare(input.tenantId,{query:input.message,retrievalQuery,answerType:routed.decision.answer_type,channel:input.channel,locale:responseLocale,brandName:input.brandName,conversationContext:generationContext},input.requestId);const executed=await executePreparedResponse(prepared,options.generationProvider||createGenerationProvider());grounded=repairGeneratedLanguage(executed.result.response,responseLocale,style);references=prepared.request.evidence_references;generation=repairedGenerationMetadata(executed.result.generation,grounded.answer!==executed.result.response.answer);attempts.push(...executed.attempts);message=grounded.answer||grounded.fallback?.message||localized[style].noEvidence;operationalOutcome=generation.status==='provider_error'&&grounded.product_cards.length===0?'generation_failure':grounded.state==='no_evidence'?'no_evidence':'grounded';if(operationalOutcome==='generation_failure'){kind='clarification';grounded=null;references=[];message=localized[style].unavailable;}else if(grounded.state==='no_evidence'){kind='clarification';grounded=null;references=[];message=localized[style].noEvidence;}}catch{kind='clarification';operationalOutcome='retrieval_failure';message=localized[style].unavailable;generation=noProvider('RETRIEVAL_UNAVAILABLE');}}
      else {const toolName=routed.decision.intent==='product_comparison'?'products.compare':'knowledge.search';const tool=await tools.execute(toolName,{query:retrievalQuery,locale:input.locale},input);toolResults.push(tool);const evidence=(tool.output as any)?.evidence||[];
      if(tool.status!=='completed'){kind='clarification';operationalOutcome='retrieval_failure';message=localized[style].unavailable;generation=noProvider(tool.error_code||'RETRIEVAL_UNAVAILABLE');}
      else if(!evidence.length){kind='clarification';operationalOutcome='no_evidence';message=localized[style].noEvidence;generation=noProvider('NO_EVIDENCE_CLARIFY');}
      else{const prepared=buildGroundedContract({query:input.message,answerType:routed.decision.answer_type,channel:input.channel,locale:responseLocale,brandName:input.brandName,tenantId:input.tenantId,evidence,conversationContext:generationContext});const executed=await executePreparedResponse(prepared,options.generationProvider||createGenerationProvider());grounded=repairGeneratedLanguage(executed.result.response,responseLocale,style);references=prepared.request.evidence_references;generation=repairedGenerationMetadata(executed.result.generation,grounded.answer!==executed.result.response.answer);attempts.push(...executed.attempts);message=grounded.answer||grounded.fallback?.message||localized[style].noEvidence;operationalOutcome=generation.status==='provider_error'&&grounded.product_cards.length===0?'generation_failure':grounded.state==='no_evidence'?'no_evidence':'grounded';if(operationalOutcome==='generation_failure'){kind='clarification';grounded=null;references=[];message=localized[style].unavailable;}else if(grounded.state==='no_evidence'){kind='clarification';grounded=null;references=[];message=localized[style].noEvidence;}}
      }
    }
    if(!policyHandoff?.requested&&kind!=='handoff'&&kind!=='social'){
      try{policyHandoff=await HandoffService.evaluateAndRequest(input.tenantId,{conversationId:input.conversationId,operationId:input.operationId,message:input.message,outcome:operationalOutcome});}catch{policyHandoff=null;}
      if(policyHandoff?.requested){kind='handoff';grounded=null;references=[];finalStage='handoff';finalNextAction='request_handoff';message=localizedHandoffMessage(style,true,Boolean(policyHandoff.available),String(policyHandoff.message||profile.handoff_wording));}
    }
    if(grounded?.product_cards?.length&&profile.sales_objective!=='assist'){finalStage='conversion_ready';finalNextAction='offer_cta';message=`${message}\n\n${profile.cta_wording}`;}
    attempts=attempts.map((attempt,index)=>({...attempt,attemptNumber:index+1}));
    const sumUsage = (field: 'promptTokens' | 'completionTokens' | 'totalTokens', fallback: number) => {
      const values = attempts.map((attempt) => attempt[field]).filter((value): value is number => typeof value === 'number');
      return values.length ? values.reduce((sum, value) => sum + value, 0) : fallback;
    };
    generation={...generation,prompt_tokens:sumUsage('promptTokens',generation.prompt_tokens),completion_tokens:sumUsage('completionTokens',generation.completion_tokens),total_tokens:sumUsage('totalTokens',generation.total_tokens),attempts:attempts.length};
    const handoffResult=kind==='handoff'?toolResults.find(result=>result.name==='handoff.request'):null;
    const handoffRequested=Boolean(policyHandoff?.requested)||(handoffResult?.status==='completed'&&handoffResult.output?.requested===true);
    const handoffAvailable=Boolean(policyHandoff?.available)||(handoffResult?.status==='completed'&&handoffResult.output?.available===true);
    const handoffMessage=kind==='handoff'?message:'No handoff requested.';
    const turn=AssistantResponseValidator.validate({contract_version:'assistant-turn-v1',kind,message,grounded,intent:routed.decision.intent,confidence:routed.decision.confidence,sales_stage:finalStage,next_action:finalNextAction,policy:{policy_version:'assistant-policy-v1',route:routed.decision.route,sensitive_action_allowed:policy.sensitiveAllowed,fresh_evidence_required:policy.freshEvidence,reason_code:policy.reasonCode},handoff:{requested:handoffRequested,available:handoffAvailable,assigned:false,reason:kind!=='handoff'?'not_requested':policyHandoff?.requested?'policy_required':handoffRequested?'customer_requested':'unavailable',message:handoffMessage},tools:toolResults,diagnostics:{contract_version:'assistant-turn-v1',intent:routed.decision.intent,confidence:routed.decision.confidence,sales_stage:finalStage,next_action:finalNextAction,route:routed.decision.route,provider_calls:attempts.length,retrieval_used:policy.freshEvidence,tool_names:toolResults.map(x=>x.name),tool_results:toolResults.map(x=>({name:x.name,status:x.status,error_code:x.error_code,duration_ms:x.duration_ms})),reason_code:policy.reasonCode}});
    generation={...generation,end_to_end_latency_ms:Math.round(performance.now()-started)};const preferences=SalesStateService.preferenceContext(input.message);const activeProduct=verifiedActiveProduct(input.message,grounded,references);await SalesStateService.save(input.tenantId,input.conversationId,input.retention,{stage:finalStage,intent:routed.decision.intent,confidence:routed.decision.confidence,nextAction:finalNextAction,customerContext:{...(preferences||{}),...(activeProduct?{active_product:activeProduct}:{})}});
    return{turn,references,generation,attempts};
  }
}
