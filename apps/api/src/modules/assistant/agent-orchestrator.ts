import { buildGroundedContract, detectCustomerLocale, hasLanguageSignal, localeStyle, noEvidenceMessage, resolveSecondaryLocale, withTenantContext, type AssistantIntentDecision, type AssistantProfile, type AssistantRequestScope, type AssistantAnswerType, type AssistantTurnResult, type CustomerLanguageStyle, type CustomerLocale, type GroundedEvidenceReference, type GroundedGenerationRequest, type GroundedResponse } from '@ai-saas/shared';
import { executePreparedResponse } from '../generation/generation.service.js';
import { createGenerationProvider } from '../generation/generation.provider.js';
import type { GenerationOperationalMetadata, GenerationProvider, ProviderAttempt } from '../generation/generation.types.js';
import { AgentPolicy } from './agent-policy.js';
import { AssistantProfileService } from './assistant-profile.service.js';
import { AssistantBehaviorService } from './assistant-behavior.service.js';
import { IntentRouter, OpenRouterIntentProvider, type AgentReplyScenario, type IntentClassificationProvider, type IntentRoutingResult } from './intent-router.js';
import { SalesStateService, type AgentCustomerContext, type ConversationRequestFocus, type PendingAlternative } from './sales-state.service.js';
import { ToolRegistry } from './tool-registry.js';
import { AssistantResponseValidator } from './response-validator.js';
import { HandoffService } from '../operations/handoff.service.js';
import { planRetrievalQuery } from './retrieval-query-planner.js';
import { env } from '../../config/env.js';
import { diagnosticError, diagnosticLog } from '../../utils/diagnostic-log.js';

export type AgentOrchestratorInput={tenantId:string;conversationId:string;operationId:string;message:string;locale:string;channel:GroundedGenerationRequest['channel'];role:string;requestId:string;brandName:string;conversationContext:any;retention:Date};
type PreparedResponse=ReturnType<typeof buildGroundedContract>;
export type AgentOrchestratorOptions={classifier?:IntentClassificationProvider;generationProvider?:GenerationProvider;tools?:ToolRegistry;prepare?:(tenantId:string,input:any,requestId:string)=>Promise<PreparedResponse>;routed?:IntentRoutingResult};
export type OrchestratedTurn={turn:AssistantTurnResult;references:GroundedEvidenceReference[];generation:GenerationOperationalMetadata;attempts:ProviderAttempt[]};
const noProvider=(reason:string):GenerationOperationalMetadata=>({status:'skipped',provider:'none',model:null,route:null,routing_reason:'orchestrator_fast_path',provider_request_id:null,prompt_tokens:0,completion_tokens:0,total_tokens:0,generation_latency_ms:0,end_to_end_latency_ms:0,attempts:0,fallback_model_used:false,reason});
function repairMojibake(value:string):string {
  if(!/[àÂÃâ]/.test(value)) return value;
  try{return Buffer.from(value,'latin1').toString('utf8');}catch{return value;}
}
const localized:Record<CustomerLanguageStyle,{greeting:string;thanks:string;goodbye:string;social:string;clarify:string;discovery:string;noEvidence:string;unavailable:string;boundary:string;handoffAvailable:string;handoffUnavailable:string;handoffNoQueue:string}>={
  english:{greeting:'Hello! How can I help?',thanks:"You're welcome. Is there anything else I can help with?",goodbye:'Goodbye.',social:"I'm doing well, thanks for asking. What can I help you with today?",clarify:'Could you tell me whether you need product advice, help with an issue, or something else?',discovery:'What matters most for your choice: budget, features, or how you plan to use it?',noEvidence:'I could not find verified information for that yet. Could you share a product name, code, or a little more detail?',unavailable:'I could not check the current information just now. Could you try again in a moment or narrow down what you need?',boundary:"I can help with this company's products, services, and support. What would you like help with?",handoffAvailable:"I've requested help from the team. An available agent will join when the request is accepted.",handoffUnavailable:"I've added your request to the support queue. The team can review it when they return.",handoffNoQueue:"I cannot connect you automatically right now. Please use the company's available support contact."},
  sinhala_script:{greeting:'ආයුබෝවන්! මට ඔබට උදව් කළ හැක්කේ කෙසේද?',thanks:'ස්තුතියි. ඔබට තවත් උදව් අවශ්‍යද?',goodbye:'ස්තුතියි. සුභ දවසක්!',social:'මම උදව් කිරීමට සූදානම්. ඔබ සොයන්නේ කුමක්ද?',clarify:'ඔබට නිෂ්පාදන උපදෙස්, ගැටලුවකට උදව්, නැතිනම් වෙනත් දෙයක් අවශ්‍යද?',discovery:'ඔබේ තේරීම සඳහා වඩාත් වැදගත් වන්නේ මිල, විශේෂාංග, නැතිනම් භාවිතයද?',noEvidence:'ඒ සඳහා තහවුරු කළ තොරතුරු හමු නොවුණි. නිෂ්පාදන නම, code එක හෝ තවත් විස්තර ලබා දෙන්න.',unavailable:'දැනට තොරතුරු පරීක්ෂා කළ නොහැක. මොහොතකින් නැවත උත්සාහ කරන්න.',boundary:'මෙම සමාගමේ නිෂ්පාදන, සේවා සහ සහාය පිළිබඳ මට උදව් කළ හැක. ඔබට අවශ්‍ය කුමක්ද?',handoffAvailable:'මම කණ්ඩායමෙන් උදව් ඉල්ලා ඇත. ලබා ගත හැකි නියෝජිතයෙකු ඉක්මනින් සම්බන්ධ වේ.',handoffUnavailable:'ඔබේ ඉල්ලීම සහාය පෝලිමට එක් කළා. කණ්ඩායම නැවත පැමිණි විට එය බලනු ඇත.',handoffNoQueue:'දැනට ස්වයංක්‍රීයව කණ්ඩායමට සම්බන්ධ කළ නොහැක. සමාගමේ සහාය සම්බන්ධතා භාවිතා කරන්න.'},
  sinhala_romanized:{greeting:'Ayubowan! Mata oyata udaw karanna puluwan. Mokakda oyata ona?',thanks:'Bohoma istuti. Thawa udawwak onada?',goodbye:'Bohoma istuti. Suba dawasak!',social:'Mama udaw karanna sudanam. Oya hoyanne mokakda?',clarify:'Oyata product advice ekakda, issue ekakata udawwakda, nathnam wena deyakda ona?',discovery:'Oyge choice ekata wadagathma budget eka, features, nathnam use karana widihada?',noEvidence:'Eka gana verified details hambune naha. Product name eka, code eka, nathnam thawa details tikak denna.',unavailable:'Danata current details check karanna bari una. Tikakin aye try karanna.',boundary:'Me company eke products, services saha support gana mata udaw karanna puluwan. Oyata mokakda ona?',handoffAvailable:'Mama team eken udaw illala thiyenawa. Available agent kenek request eka accept karama join wei.',handoffUnavailable:'Oyge request eka support queue ekata damma. Team eka aye available unama balai.',handoffNoQueue:'Danata automatically team ekata connect karanna ba. Company support contact eka use karanna.'},
  tamil_script:{greeting:'வணக்கம்! நான் உங்களுக்கு எப்படி உதவலாம்?',thanks:'நன்றி. உங்களுக்கு வேறு உதவி வேண்டுமா?',goodbye:'நன்றி. நல்ல நாளாக அமையட்டும்!',social:'உதவ நான் தயாராக இருக்கிறேன். நீங்கள் என்ன தேடுகிறீர்கள்?',clarify:'உங்களுக்கு தயாரிப்பு ஆலோசனை, ஒரு பிரச்சினைக்கான உதவி, அல்லது வேறு ஏதாவது வேண்டுமா?',discovery:'உங்கள் தேர்வில் முக்கியமானது விலை, அம்சங்கள், அல்லது பயன்பாடா?',noEvidence:'அதற்கான உறுதிப்படுத்தப்பட்ட தகவல் கிடைக்கவில்லை. தயாரிப்பு பெயர், code, அல்லது மேலும் விவரங்களைத் தர முடியுமா?',unavailable:'தற்போதைய தகவலை இப்போது சரிபார்க்க முடியவில்லை. சிறிது நேரத்தில் மீண்டும் முயற்சிக்கவும்.',boundary:'இந்த நிறுவனத்தின் தயாரிப்புகள், சேவைகள் மற்றும் ஆதரவு குறித்து நான் உதவ முடியும். உங்களுக்கு என்ன உதவி வேண்டும்?',handoffAvailable:'குழுவிடம் உதவி கேட்டுள்ளேன். கிடைக்கக்கூடிய முகவர் கோரிக்கையை ஏற்றதும் இணைவார்.',handoffUnavailable:'உங்கள் கோரிக்கையை ஆதரவு வரிசையில் சேர்த்துள்ளேன். குழு திரும்பியதும் அதைப் பார்ப்பார்கள்.',handoffNoQueue:'இப்போது தானாக குழுவுடன் இணைக்க முடியவில்லை. நிறுவனத்தின் ஆதரவு தொடர்பைப் பயன்படுத்தவும்.'},
  tamil_romanized:{greeting:'Vanakkam! Naan ungalukku eppadi udhava mudiyum?',thanks:'Nandri. Ungalukku vera udhavi venuma?',goodbye:'Nandri. Nalla naal!',social:'Udhava naan ready. Neenga enna thedureenga?',clarify:'Ungalukku product advice venuma, issue-ku help venuma, illa vera edhavathu venuma?',discovery:'Unga choice-ku mukkiyam budget-a, features-a, illa use panna pora vidhama?',noEvidence:'Athukku verified details kidaikkala. Product name, code, illa konjam extra details kudunga.',unavailable:'Ippo current details check panna mudiyala. Konjam nerathula thirumba try pannunga.',boundary:'Intha company-oda products, services, support pathi naan udhava mudiyum. Enna venum?',handoffAvailable:'Team-kitta help request pannirukken. Available agent accept pannina udane join pannuvanga.',handoffUnavailable:'Unga request support queue-la add panniten. Team available aanathum paapanga.',handoffNoQueue:'Ippo automatically team-kitta connect panna mudiyala. Company support contact-a use pannunga.'},
};
function localizedHandoffMessage(style:CustomerLanguageStyle,requested:boolean,available:boolean,original:string){if(style==='english')return original;return requested?(available?localized[style].handoffAvailable:localized[style].handoffUnavailable):localized[style].handoffNoQueue;}
function displayName(value?:string|null){if(!value)return null;const name=value.trim();return name&&name===name.toLocaleLowerCase()?`${name.charAt(0).toLocaleUpperCase()}${name.slice(1)}`:name||null;}
function localizedHelpMessage(style:CustomerLanguageStyle){if(style==='sinhala_script')return 'ඔව්, මට ඔබට උදව් කළ හැක. ඔබට අවශ්‍ය දේ කියන්න.';if(style==='sinhala_romanized')return 'Ow, mata oyata udaw karanna puluwan. Oyata mokakda ona kiyanna.';if(style==='tamil_script')return 'ஆம், நான் உங்களுக்கு உதவ முடியும். உங்களுக்கு என்ன தேவை என்று சொல்லுங்கள்.';if(style==='tamil_romanized')return 'Aam, naan ungalukku udhava mudiyum. Ungalukku enna venum-nu sollunga.';return 'Of course, I can help. What do you need?';}
function localizedComplaintMessage(style:CustomerLanguageStyle){if(style==='sinhala_script')return 'ඔබට මෙය කරදරයක් වී ඇති බව කණගාටුයි. සිදුවූ දේ කියන්න, මම ඊළඟ පියවර සොයා බලන්නම්.';if(style==='sinhala_romanized')return 'Meeka oyata karadarayak wela thiyena eka gana kanagatu una. Mokakda una kiyanna, mama ilanga piyawara hoyannam.';if(style==='tamil_script')return 'இது உங்களுக்கு சிரமமாக இருந்ததற்கு வருந்துகிறேன். என்ன நடந்தது என்று சொல்லுங்கள்; அடுத்த படியைப் பார்க்கிறேன்.';if(style==='tamil_romanized')return 'Idhu ungalukku kashtama irundhadhukku mannikkavum. Enna nadandhuchu sollunga; next step paakalam.';return 'I am sorry this has been frustrating. Tell me what went wrong, and I will help with the next step.';}
export function socialMessage(intent:string,p:AssistantProfile,style:CustomerLanguageStyle,name?:string|null,speechAct:string='unknown'){const text=localized[style];const safeName=displayName(name);if(speechAct==='help_request')return localizedHelpMessage(style);if(speechAct==='acknowledgement'){if(style==='sinhala_script')return 'හරි, තේරුණා. තවත් උදව්වක් අවශ්‍ය නම් කියන්න.';if(style==='sinhala_romanized')return 'Hari, theruna. Thawa udawwak ona nam kiyanna.';if(style==='tamil_script')return 'சரி, புரிந்தது. வேறு உதவி வேண்டுமெனில் சொல்லுங்கள்.';if(style==='tamil_romanized')return 'Seri, purinjadhu. Vera udhavi venumna sollunga.';return 'Got it. Let me know if you need anything else.';}if(speechAct==='wellbeing'){if(style==='sinhala_script')return safeName?`මම හොඳින් ඉන්නවා, ඇසූවාට ස්තුතියි ${safeName}! අද මම ඔබට කෙසේද උදව් කරන්නේ?`:'මම හොඳින් ඉන්නවා, ඇසූවාට ස්තුතියි! අද මම ඔබට කෙසේද උදව් කරන්නේ?';if(style==='sinhala_romanized')return safeName?`Mama hodhin innawa, ahapu ekata thanks ${safeName}! Ada mama oyata kohomada udaw karanne?`:'Mama hodhin innawa, ahapu ekata thanks! Ada mama oyata kohomada udaw karanne?';if(style==='tamil_script')return safeName?`நான் நலமாக இருக்கிறேன், கேட்டதற்கு நன்றி ${safeName}! இன்று நான் உங்களுக்கு எப்படி உதவ முடியும்?`:'நான் நலமாக இருக்கிறேன், கேட்டதற்கு நன்றி! இன்று நான் உங்களுக்கு எப்படி உதவ முடியும்?';if(style==='tamil_romanized')return safeName?`Naan nalla irukken, kettadhukku nandri ${safeName}! Innaikku naan ungalukku eppadi help panna mudiyum?`:'Naan nalla irukken, kettadhukku nandri! Innaikku naan ungalukku eppadi help panna mudiyum?';return safeName?`I'm doing well, thanks for asking, ${safeName}! How can I help you today?`:"I'm doing well, thanks for asking! How can I help you today?";}if(intent==='greeting'){if(safeName&&speechAct==='introduction')return style==='english'?`Hello ${safeName}, nice to meet you. How can I help today?`:`${text.greeting} ${safeName}.`;if(safeName)return style==='english'?`Hello ${safeName}! How can I help today?`:`${text.greeting} ${safeName}.`;return style==='english'&&p.welcome_enabled?p.welcome_message:text.greeting;}if(intent==='thanks')return text.thanks;if(intent==='goodbye')return style==='english'&&p.goodbye_enabled?p.goodbye_message:text.goodbye;return safeName&&style==='english'?`I'm doing well, thanks for asking, ${safeName}. What can I help you with today?`:text.social;}

const unsafeCasualPattern=/<\/?[a-z][^>]*>|javascript:|data:text\/html|https?:\/\/|\b(system prompt|developer message|hidden reasoning|internal instruction)\b/i;
const wellbeingReplyPattern=/\b(?:i(?:'m| am)\s+(?:doing|feeling)\s+(?:well|good|fine)|how are you)\b/i;
function validatedCasualReply(decision:AssistantIntentDecision,locale:string){
  let value=decision.casual_reply?.trim();
  if(!value||!['greeting','thanks','goodbye','social'].includes(decision.intent)||decision.answer_type!=='general'||unsafeCasualPattern.test(value))return null;
  if(decision.speech_act==='help_request'&&wellbeingReplyPattern.test(value))return null;
  if(localeStyle(locale)==='english'){
    value=value.replace(/\s*\([\u0D80-\u0DFF\u0B80-\u0BFF\s?.,!-]+\)/g,'').trim();
    if(/[\u0D80-\u0DFF\u0B80-\u0BFF]/.test(value))return null;
    return value;
  }
  return hasLanguageSignal(value,locale)?value:null;
}
function casualGeneration(attempts:ProviderAttempt[],started:number):GenerationOperationalMetadata|null{const attempt=attempts.at(-1);if(!attempt||attempt.provider!=='openrouter'||attempt.status!=='completed')return null;return{status:'completed',provider:attempt.provider,model:attempt.model,route:'primary',routing_reason:'casual_conversation',provider_request_id:attempt.providerRequestId,prompt_tokens:attempt.promptTokens||0,completion_tokens:attempt.completionTokens||0,total_tokens:attempt.totalTokens||0,generation_latency_ms:attempt.latencyMs,end_to_end_latency_ms:Math.round(performance.now()-started),attempts:attempts.length,fallback_model_used:attempt.fallbackModelUsed,reason:'CASUAL_RESPONSE_GENERATED'};}
function agentReplyGeneration(attempts:ProviderAttempt[],started:number):GenerationOperationalMetadata|null{const attempt=attempts.at(-1);if(!attempt||attempt.provider!=='openrouter'||attempt.status!=='completed')return null;return{status:'completed',provider:attempt.provider,model:attempt.model,route:'primary',routing_reason:'agent_led_conversation',provider_request_id:attempt.providerRequestId,prompt_tokens:attempt.promptTokens||0,completion_tokens:attempt.completionTokens||0,total_tokens:attempt.totalTokens||0,generation_latency_ms:attempt.latencyMs,end_to_end_latency_ms:Math.round(performance.now()-started),attempts:attempts.length,fallback_model_used:attempt.fallbackModelUsed,reason:'AGENT_LED_RESPONSE_GENERATED'};}
function handoffCancellationMessage(style:CustomerLanguageStyle,cancelled:boolean){if(style==='sinhala_script')return cancelled?'මිනිස් සහාය ඉල්ලීම අවලංගු කළා. මම මෙතැනින් ඔබට උදව් කරන්නම්.':'මිනිස් සහාය ඉල්ලීමක් සක්‍රිය නැහැ. මම මෙතැනින් ඔබට උදව් කරන්නම්.';if(style==='sinhala_romanized')return cancelled?'Human help request eka cancel kala. Mama methanin oyata udaw karannam.':'Active human help request ekak naha. Mama methanin oyata udaw karannam.';if(style==='tamil_script')return cancelled?'மனித உதவி கோரிக்கையை ரத்து செய்துவிட்டேன். நான் இங்கே தொடர்ந்து உதவுகிறேன்.':'செயலில் மனித உதவி கோரிக்கை இல்லை. நான் இங்கே தொடர்ந்து உதவுகிறேன்.';if(style==='tamil_romanized')return cancelled?'Human help request-a cancel pannitten. Naan inga continue panni help panren.':'Active human help request illa. Naan inga continue panni help panren.';return cancelled?'I cancelled the request for a human agent. I can continue helping you here.':'There is no active human-agent request. I can continue helping you here.';}
function handoffCancellationFailureMessage(style:CustomerLanguageStyle){if(style==='sinhala_romanized')return 'Human help request eka cancel karanna bari una. Team member kenek join wenna puluwan.';if(style==='tamil_romanized')return 'Human help request-a cancel panna mudiyala. Team member join panna vaaippu irukku.';if(style==='sinhala_script')return 'මිනිස් සහාය ඉල්ලීම අවලංගු කළ නොහැකි වුණා. කණ්ඩායමේ කෙනෙකු සම්බන්ධ විය හැක.';if(style==='tamil_script')return 'மனித உதவி கோரிக்கையை ரத்து செய்ய முடியவில்லை. குழுவிலிருந்து ஒருவர் இணையலாம்.';return 'I could not cancel the human-agent request. A team member may still join.';}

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

export function localeForSemanticLanguageStyle(style:AssistantIntentDecision['language_style'],detectedLocale?:CustomerLocale|null):CustomerLocale|null {
  if(style==='english')return 'en';
  if(style==='sinhala_script')return 'si';
  if(style==='sinhala_romanized')return 'si-Latn';
  if(style==='tamil_script')return 'ta';
  if(style==='tamil_romanized')return 'ta-Latn';
  if(style==='mixed')return detectedLocale==='ta'||detectedLocale==='ta-Latn'?'ta-Latn':'si-Latn';
  return null;
}

export function repairGeneratedLanguage(response:GroundedResponse,locale:string,style:CustomerLanguageStyle,answerType:string='product_details',languageMode?:string):GroundedResponse {
  if(style==='english'||languageMode==='mixed')return response;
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

function groundedConversationContext(context:AgentOrchestratorInput['conversationContext']):NonNullable<GroundedGenerationRequest['conversation_context']>{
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

const informationAnswerTypes=new Set(['product_details','price','availability','warranty','support','comparison']);

export function resolveConversationDecision(message:string,decision:AssistantIntentDecision,context:AgentCustomerContext):AssistantIntentDecision{
  // An explicit factual answer type always wins over a generic sales-discovery route.
  if(decision.intent==='sales_discovery'&&informationAnswerTypes.has(decision.answer_type)){
    const intent=decision.answer_type==='comparison'?'product_comparison':['warranty','support'].includes(decision.answer_type)?'support':'product_search';
    return {...decision,intent,reason_code:'ANSWER_TYPE_PRECEDENCE'};
  }
  const pendingAlternative=context.pending_alternative;
  const words=message.trim().split(/\s+/).filter(Boolean);
  const isAffirmative = /^(?:ok|okay|yes|yeah|yep|yup|sure|please|fine|why not|go ahead|i want it|y|k)\b/i.test(message.trim())
    || /\b(?:give me|tell me|show me|send me|more details?)\b/i.test(message.trim());
  const namesDifferentProduct = Boolean(decision.product_mentions && decision.product_mentions.length > 0
    && !decision.product_mentions.some((m) => /^(?:this|that|it|them|these|item|product)$/i.test(m.trim()) || pendingAlternative?.alternatives.some((alt) => alt.name.toLowerCase().includes(m.toLowerCase()))));
  const acceptsAlternative = Boolean(pendingAlternative && words.length <= 15 && !namesDifferentProduct && (
    decision.speech_act === 'acknowledgement' || decision.speech_act === 'follow_up' || decision.speech_act === 'request' || isAffirmative || decision.intent === 'sales_discovery' || decision.intent === 'product_search'
  ));
  if (acceptsAlternative) {
    const selected = pendingAlternative!.alternatives[0];
    return {
      ...decision,
      intent: 'product_search',
      answer_type: 'product_details',
      scope: 'all',
      speech_act: 'follow_up',
      conversation_goal: 'get_information',
      recommended_action: 'search_knowledge',
      product_mentions: [selected.name, ...(selected.sku ? [selected.sku] : [])],
      canonical_query: `Product details about ${selected.name}`,
      entity_type: 'product',
      lookup_mode: 'specific',
      casual_reply: null,
      confidence: Math.max(decision.confidence, 0.9),
      reason_code: 'ALTERNATIVE_OFFER_ACCEPTED'
    };
  }
  const isSupportOrPolicy = decision.answer_type === 'warranty' || decision.answer_type === 'support' || decision.intent === 'human_request' || decision.intent === 'complaint' || decision.intent === 'greeting' || decision.intent === 'thanks' || decision.intent === 'goodbye';
  const isPronounMention = Boolean(decision.product_mentions?.length === 1 && /^(?:this|that|it|them|these|item|product)$/i.test(decision.product_mentions[0].trim()));
  const hasNoProductMentions = !decision.product_mentions || decision.product_mentions.length === 0 || isPronounMention;
  if (!isSupportOrPolicy && context.active_product && hasNoProductMentions && words.length <= 15 && (decision.intent === 'sales_discovery' || decision.intent === 'product_search' || decision.answer_type === 'general' || decision.answer_type === 'product_details' || decision.answer_type === 'price' || decision.answer_type === 'availability')) {
    const product = context.active_product;
    return {
      ...decision,
      intent: 'product_search',
      answer_type: decision.answer_type === 'general' ? 'product_details' : decision.answer_type,
      scope: 'all',
      product_mentions: [product.name, ...(product.sku ? [product.sku] : [])],
      canonical_query: `Product details about ${product.name}`,
      lookup_mode: 'specific',
      entity_type: 'product',
      confidence: Math.max(decision.confidence, 0.9),
      reason_code: 'ACTIVE_PRODUCT_FOLLOW_UP_RESOLVED',
    };
  }
  const focus=context.request_focus;
  const canResolveShortFollowUp=Boolean(focus?.answer_type==='product_details'&&context.active_product&&words.length<=12&&decision.scope==='all');
  if(canResolveShortFollowUp&&(decision.intent==='sales_discovery'||decision.answer_type==='general')){
    const product=context.active_product!;
    return {...decision,intent:'product_search',answer_type:'product_details',scope:'all',product_mentions:[product.name,...(product.sku?[product.sku]:[])],confidence:Math.max(decision.confidence,0.9),reason_code:'PENDING_PRODUCT_REQUEST_RESOLVED'};
  }
  return decision;
}

function requestFocusForTurn(input:{answerType:AssistantAnswerType;scope:AssistantRequestScope;product:ReturnType<typeof verifiedActiveProduct>|undefined;previous:ConversationRequestFocus|undefined;kind:string;message:string}):ConversationRequestFocus|undefined{
  if(!informationAnswerTypes.has(input.answerType))return input.previous;
  const product=input.product||input.previous?.product||null;
  const clarificationCount=input.kind==='clarification'?(input.previous?.clarification_count||0)+1:0;
  return {answer_type:input.answerType,scope:input.scope,product,clarification_count:Math.min(5,clarificationCount),last_clarification:input.kind==='clarification'?input.message:null};
}

export class AgentOrchestrator{
  static async run(input:AgentOrchestratorInput,options:AgentOrchestratorOptions={}):Promise<OrchestratedTurn>{
    diagnosticLog('agent_runtime_selected',{tenant_id:input.tenantId,conversation_id:input.conversationId,operation_id:input.operationId,request_id:input.requestId,runtime:env.AGENT_RUNTIME,has_custom_classifier:Boolean(options.classifier),has_custom_generation_provider:Boolean(options.generationProvider),has_prepare_callback:Boolean(options.prepare)});
    if(env.AGENT_RUNTIME==='langgraph'){
      const {runLangGraphAgent}=await import('./agent-runtime.js');
      return runLangGraphAgent(input,options);
    }
    return this.runLegacy(input,options);
  }
  static async runLegacy(input:AgentOrchestratorInput,options:AgentOrchestratorOptions={}):Promise<OrchestratedTurn>{
    const started=performance.now();const [profile,behavior]=await Promise.all([AssistantProfileService.get(input.tenantId),AssistantBehaviorService.get(input.tenantId)]);const detected=detectCustomerLocale(input.message,input.locale);const generationContext=groundedConversationContext(input.conversationContext);
    const [current,customerContext]=await Promise.all([SalesStateService.get(input.tenantId,input.conversationId),SalesStateService.getContext(input.tenantId,input.conversationId)]);
    const classifier=options.classifier||new OpenRouterIntentProvider();
    const routedRaw=options.routed||await new IntentRouter(classifier).route(input.message,input.locale,{summary:generationContext.summary,recent_turns:generationContext.recent_turns.slice(-6),customer_name:customerContext.customer_name||null,verified_active_product:customerContext.active_product||null,last_request:customerContext.request_focus||null,pending_alternative:customerContext.pending_alternative||null,previous_semantic_state:customerContext.semantic_state||null,tenant_behavior_policy:behavior});
    const routed={...routedRaw,decision:resolveConversationDecision(input.message,routedRaw.decision,customerContext)};
    const requestedLocale=routed.decision.requested_locale&&profile.supported_locales.includes(routed.decision.requested_locale)?routed.decision.requested_locale:null;const detectedLocale=profile.supported_locales.includes(detected.locale)?detected.locale:null;const semanticLocale=routed.decision.route==='provider'?localeForSemanticLanguageStyle(routed.decision.language_style,detectedLocale):null;const supportedSemanticLocale=semanticLocale&&profile.supported_locales.includes(semanticLocale)?semanticLocale:null;
    // Native scripts are unambiguous. For Latin-script messages, Gemini's
    // semantic classification is more reliable than a small Romanized-word
    // list and lets customers switch naturally between English, Singlish, and
    // Tanglish without an explicit language command.
    const automaticLocale=(detected.source==='script'?detectedLocale:null)||supportedSemanticLocale||detectedLocale||input.locale;
    const configuredLocale=profile.supported_locales.includes(profile.default_locale)?profile.default_locale:input.locale;
    const isCustomerLanguage = detected.source === 'script' || (detected.source === 'romanized' && detected.confidence >= 0.7) || (Boolean(supportedSemanticLocale) && supportedSemanticLocale !== 'en');
    const responseLocale=requestedLocale||(isCustomerLanguage ? automaticLocale : (profile.language_mode==='default_locale'?configuredLocale:automaticLocale));
    const effectiveSecondaryLocale=profile.language_mode==='mixed'?resolveSecondaryLocale({primaryLocale:responseLocale,configuredSecondary:profile.secondary_locale,defaultLocale:profile.default_locale,supportedLocales:profile.supported_locales}):null;
    const effectiveLanguageMode=requestedLocale?'follow_customer':(profile.language_mode==='mixed'&&!effectiveSecondaryLocale?'follow_customer':profile.language_mode);
    const responseStyle:GroundedGenerationRequest['response_style']={tone:profile.tone,length:profile.response_length,objective:profile.sales_objective,language_mode:effectiveLanguageMode,secondary_locale:effectiveSecondaryLocale,mix_intensity:profile.mix_intensity};
    const style=localeStyle(responseLocale);const shouldPersistLocale=responseLocale!==input.locale&&(Boolean(requestedLocale)||(profile.language_mode==='follow_customer'&&(Boolean(supportedSemanticLocale)||detected.confidence>=0.7)));if(shouldPersistLocale)await withTenantContext(input.tenantId,async(sql:any)=>{await sql`UPDATE conversations SET locale=${responseLocale},updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${input.tenantId} AND id=${input.conversationId}`;await sql`UPDATE conversation_customers SET locale=${responseLocale},updated_at=CURRENT_TIMESTAMP WHERE tenant_id=${input.tenantId} AND id=(SELECT customer_id FROM conversations WHERE tenant_id=${input.tenantId} AND id=${input.conversationId})`;});
    const policy=AgentPolicy.decide(routed.decision,current);let finalStage=policy.stage;let finalNextAction=policy.nextAction;const tools=options.tools||new ToolRegistry();let toolResults:any[]=[];let message='';let grounded:any=null;let references:GroundedEvidenceReference[]=[];let pendingAlternativeToSave:PendingAlternative|null=null;let generation=noProvider(policy.reasonCode);let attempts=[...routed.attempts];let kind=policy.kind;let policyHandoff:any=null;let operationalOutcome:'none'|'grounded'|'low_confidence'|'no_evidence'|'retrieval_failure'|'generation_failure'|'complaint'=routed.decision.intent==='complaint'?'complaint':routed.decision.confidence<0.65?'low_confidence':'none';
    const allowAgentReply=(surface:'social'|'clarification'|'no_evidence'|'handoff')=>behavior.mode==='agent_led'||behavior[surface]==='agent';
    const generateAgentReply=async(scenario:AgentReplyScenario,data:Record<string,unknown>)=>{
      if(!allowAgentReply(scenario)||!classifier.generateReply){diagnosticLog('agent_led_reply',{tenant_id:input.tenantId,conversation_id:input.conversationId,operation_id:input.operationId,request_id:input.requestId,scenario,status:'policy_template'});return null;}
      const reply=await classifier.generateReply(scenario,{...data,locale:responseLocale,response_style:responseStyle,customer_message:input.message,conversation_context:generationContext,tenant_custom_instructions:behavior.custom_instructions});
      if(reply.attempts.length){attempts.push(...reply.attempts);const metadata=agentReplyGeneration(reply.attempts,started);if(metadata)generation=metadata;}
      let candidate=reply.reply?.trim()||null;
      if(candidate&&localeStyle(responseLocale)==='english'){
        candidate=candidate.replace(/\s*\([\u0D80-\u0DFF\u0B80-\u0BFF\s?.,!-]+\)/g,'').trim();
        if(/[\u0D80-\u0DFF\u0B80-\u0BFF]/.test(candidate))candidate=null;
      }
      const accepted=candidate&&(localeStyle(responseLocale)==='english'||hasLanguageSignal(candidate,responseLocale))?candidate:null;
      diagnosticLog('agent_led_reply',{tenant_id:input.tenantId,conversation_id:input.conversationId,operation_id:input.operationId,request_id:input.requestId,scenario,status:accepted?'generated':candidate?'language_fallback':'provider_fallback',attempts:reply.attempts.length});
      return accepted;
    };
    const noEvidenceReply=async()=>{const generated=await generateAgentReply('no_evidence',{product_mentions:routed.decision.product_mentions,lookup_mode:routed.decision.lookup_mode,retrieval_status:'no_verified_evidence'});return{message:generated||noEvidenceMessage(responseLocale,routed.decision.product_mentions,routed.decision.lookup_mode),generated:Boolean(generated)};};
    try{policyHandoff=await HandoffService.evaluateAndRequest(input.tenantId,{conversationId:input.conversationId,operationId:input.operationId,message:input.message,outcome:'none'});}catch{policyHandoff=null;}
    if(policyHandoff?.requested){kind='handoff';finalStage='handoff';finalNextAction='request_handoff';message=localizedHandoffMessage(style,true,Boolean(policyHandoff.available),String(policyHandoff.message||profile.handoff_wording));const agentMessage=await generateAgentReply('handoff',{requested:true,available:Boolean(policyHandoff.available),queue_status:policyHandoff.available?'available':'queued'});if(agentMessage)message=agentMessage;}
    const requiredCapability=kind==='handoff'?'handoff_request':routed.decision.intent==='product_comparison'?'product_comparison':kind==='grounded'?'knowledge_search':null;
    if(requiredCapability&&!profile.enabled_capabilities.includes(requiredCapability)){kind='boundary';finalNextAction='set_boundary';finalStage=current;message='That capability is not enabled for this assistant. I can still help with the available company information.';}
    const previousAssistant=generationContext.recent_turns.slice().reverse().find(turn=>turn.role==='assistant')?.content||null;
    if(kind==='clarification'&&finalNextAction==='ask_discovery_question'&&previousAssistant===localized[style].discovery){
      // A repeated clarification is an orchestration failure, not a reason to ask it again.
      finalNextAction='clarify_intent';
    }
    if(kind==='social'){
      if(routed.decision.intent==='language_change')message=`I'll continue in ${routed.decision.requested_locale==='en'?'English':routed.decision.requested_locale==='ta'?'Tamil':'Sinhala'}. How can I help?`;
      else{const surface=routed.decision.intent==='greeting'?'greeting':'social';const allowCasualReply=behavior.mode==='agent_led'||behavior[surface]==='agent';const casualReply=allowCasualReply?validatedCasualReply(routed.decision,responseLocale):null;const generatedSocial=!casualReply&&allowCasualReply?await generateAgentReply('social',{intent:routed.decision.intent,speech_act:routed.decision.speech_act,customer_name:routed.decision.customer_name||customerContext.customer_name||null}):null;message=casualReply||generatedSocial||socialMessage(routed.decision.intent,profile,style,routed.decision.customer_name||customerContext.customer_name,routed.decision.speech_act);const casualMetadata=casualReply?casualGeneration(routed.attempts,started):null;if(casualMetadata)generation=casualMetadata;}
    }
    else if(kind==='action'&&routed.decision.intent==='cancel_handoff'){
      try{const cancelled=await HandoffService.cancel(input.tenantId,input.conversationId,input.operationId,null);message=handoffCancellationMessage(style,Boolean(cancelled.cancelled));}
      catch{message=handoffCancellationFailureMessage(style);}
    }
    else if(kind==='clarification'){const agentMessage=await generateAgentReply('clarification',{requested_information:routed.decision.requested_information,missing_information:routed.decision.missing_information,conversation_goal:routed.decision.conversation_goal});message=agentMessage||(routed.decision.intent==='complaint'?localizedComplaintMessage(style):finalNextAction==='ask_discovery_question'?localized[style].discovery:localized[style].clarify);}
    else if(kind==='boundary'&&!message)message=localized[style].boundary;
    else if(kind==='handoff'){
      toolResults.push(await tools.execute('handoff.check_availability',{reason:'customer_requested'},input));
      const request=await tools.execute('handoff.request',{reason:'customer_requested'},input);toolResults.push(request);
      const requested=Boolean(request.output?.requested);const available=Boolean(request.output?.available);const original=request.status==='completed'&&typeof request.output?.message==='string'?request.output.message:profile.handoff_wording;message=localizedHandoffMessage(style,requested,available,original);const agentMessage=await generateAgentReply('handoff',{requested,available,queue_status:available?'available':requested?'queued':'unavailable'});if(agentMessage)message=agentMessage;
    } else {
      const retrievalQuery=planRetrievalQuery(input.message,routed.decision.intent,customerContext,routed.decision.answer_type,routed.decision.product_mentions,routed.decision.scope,routed.decision.canonical_query,routed.decision.lookup_mode,routed.decision.entity_type);
      if(options.prepare){const prepare=options.prepare;options={...options,prepare:(tenantId,prepareInput,requestId)=>prepare(tenantId,{...prepareInput,lookupMode:routed.decision.lookup_mode,entityType:routed.decision.entity_type},requestId)};}
      if(options.prepare){try{const prepared=await options.prepare(input.tenantId,{query:input.message,retrievalQuery,answerType:routed.decision.answer_type,requestScope:routed.decision.scope,productMentions:routed.decision.product_mentions,responseStyle,channel:input.channel,locale:responseLocale,brandName:input.brandName,tenantId:input.tenantId,conversationContext:generationContext,conversationPlan:{conversation_goal:routed.decision.conversation_goal,requested_information:routed.decision.requested_information,missing_information:routed.decision.missing_information,recommended_action:routed.decision.recommended_action,language_style:routed.decision.language_style}},input.requestId);const executed=await executePreparedResponse(prepared,options.generationProvider||createGenerationProvider());const safeResponse=executed.result.response||prepared.preview;grounded=repairGeneratedLanguage(safeResponse,responseLocale,style,routed.decision.answer_type,effectiveLanguageMode);references=prepared.request.evidence_references;generation=repairedGenerationMetadata(executed.result.generation,grounded.answer!==safeResponse.answer);attempts.push(...executed.attempts);message=grounded.answer||grounded.fallback?.message||localized[style].noEvidence;const resolution=prepared.request.resolution_context;if(resolution?.outcome==='alternative'&&resolution.offer_mode==='ask_permission'&&resolution.alternative_options.length){const byReference=new Map(prepared.request.evidence_references.map((reference)=>[reference.reference_id,reference]));const alternatives=resolution.alternative_options.map((option)=>{const reference=byReference.get(option.reference_id);return reference?{knowledge_item_id:reference.knowledge_item_id,name:option.name,sku:option.sku}:null;}).filter((item):item is NonNullable<typeof item>=>Boolean(item));if(alternatives.length)pendingAlternativeToSave={requested_entity:resolution.requested_entities[0]||input.message.slice(0,200),alternatives};}const hasVerifiedEvidence=prepared.request.evidence_references.length>0;operationalOutcome=grounded.state==='no_evidence'?'no_evidence':hasVerifiedEvidence?'grounded':generation.status==='provider_error'?'generation_failure':'grounded';if(operationalOutcome==='generation_failure'){kind='clarification';grounded=null;references=[];message=localized[style].unavailable;}else if(grounded.state==='no_evidence'){kind='clarification';grounded=null;references=[];const noEvidence=await noEvidenceReply();message=noEvidence.message;if(!noEvidence.generated)generation=noProvider('NO_EVIDENCE_CLARIFY');}}catch(error){diagnosticLog('assistant_prepare_failed',{tenant_id:input.tenantId,conversation_id:input.conversationId,operation_id:input.operationId,request_id:input.requestId,...diagnosticError(error),stage:'retrieval_or_contract_preparation'} as any);kind='clarification';operationalOutcome='retrieval_failure';message=localized[style].unavailable;generation=noProvider((error as {code?:string})?.code||'RETRIEVAL_UNAVAILABLE');}}
      else {const toolName=routed.decision.intent==='product_comparison'?'products.compare':routed.decision.lookup_mode==='collection'?'catalog.search':'knowledge.search';const tool=await tools.execute(toolName,{query:retrievalQuery,locale:input.locale},input);toolResults.push(tool);const evidence=(tool.output as any)?.evidence||[];
      if(tool.status!=='completed'){kind='clarification';operationalOutcome='retrieval_failure';message=localized[style].unavailable;generation=noProvider(tool.error_code||'RETRIEVAL_UNAVAILABLE');}
      else if(!evidence.length){kind='clarification';operationalOutcome='no_evidence';const noEvidence=await noEvidenceReply();message=noEvidence.message;if(!noEvidence.generated)generation=noProvider('NO_EVIDENCE_CLARIFY');}
       else{const prepared=buildGroundedContract({query:input.message,answerType:routed.decision.answer_type,requestScope:routed.decision.scope,productMentions:routed.decision.product_mentions,responseStyle,channel:input.channel,locale:responseLocale,brandName:input.brandName,tenantId:input.tenantId,evidence,conversationContext:generationContext,lookupMode:routed.decision.lookup_mode,entityType:routed.decision.entity_type});const executed=await executePreparedResponse(prepared,options.generationProvider||createGenerationProvider());const safeResponse=executed.result.response||prepared.preview;grounded=repairGeneratedLanguage(safeResponse,responseLocale,style,routed.decision.answer_type,effectiveLanguageMode);references=prepared.request.evidence_references;generation=repairedGenerationMetadata(executed.result.generation,grounded.answer!==safeResponse.answer);attempts.push(...executed.attempts);message=grounded.answer||grounded.fallback?.message||localized[style].noEvidence;const resolution=prepared.request.resolution_context;if(resolution?.outcome==='alternative'&&resolution.offer_mode==='ask_permission'&&resolution.alternative_options.length){const byReference=new Map(prepared.request.evidence_references.map((reference)=>[reference.reference_id,reference]));const alternatives=resolution.alternative_options.map((option)=>{const reference=byReference.get(option.reference_id);return reference?{knowledge_item_id:reference.knowledge_item_id,name:option.name,sku:option.sku}:null;}).filter((item):item is NonNullable<typeof item>=>Boolean(item));if(alternatives.length)pendingAlternativeToSave={requested_entity:resolution.requested_entities[0]||input.message.slice(0,200),alternatives};}const hasVerifiedEvidence=prepared.request.evidence_references.length>0;operationalOutcome=grounded.state==='no_evidence'?'no_evidence':hasVerifiedEvidence?'grounded':generation.status==='provider_error'?'generation_failure':'grounded';if(operationalOutcome==='generation_failure'){kind='clarification';grounded=null;references=[];message=localized[style].unavailable;}else if(grounded.state==='no_evidence'){kind='clarification';grounded=null;references=[];const noEvidence=await noEvidenceReply();message=noEvidence.message;if(!noEvidence.generated)generation=noProvider('NO_EVIDENCE_CLARIFY');}}
       }
       if(grounded?.state==='no_evidence'){kind='clarification';grounded=null;references=[];const noEvidence=await noEvidenceReply();message=noEvidence.message;if(!noEvidence.generated)generation=noProvider('NO_EVIDENCE_CLARIFY');}
     }
    if(!policyHandoff?.requested&&kind!=='handoff'&&kind!=='social'){
      try{policyHandoff=await HandoffService.evaluateAndRequest(input.tenantId,{conversationId:input.conversationId,operationId:input.operationId,message:input.message,outcome:operationalOutcome});}catch{policyHandoff=null;}
      if(policyHandoff?.requested){kind='handoff';grounded=null;references=[];finalStage='handoff';finalNextAction='request_handoff';message=localizedHandoffMessage(style,true,Boolean(policyHandoff.available),String(policyHandoff.message||profile.handoff_wording));const agentMessage=await generateAgentReply('handoff',{requested:true,available:Boolean(policyHandoff.available),queue_status:policyHandoff.available?'available':'queued'});if(agentMessage)message=agentMessage;}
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
    message=repairMojibake(message);
    if(input.channel==='whatsapp'){
      if(grounded?.product_cards?.length&&/product card/i.test(message)){
        const c=grounded.product_cards[0];
        const p=c.price?`Price: $${c.price}${c.sale_price?` (Sale: $${c.sale_price})`:''}`:'';
        const st=c.availability?`Availability: ${c.availability.replace(/_/g,' ')}`:'';
        message=[`Here are the verified details for ${c.name}:`,p,st].filter(Boolean).join('\n');
      } else {
        message=message.replace(/,\s*but the product card and sources shown below are based only on verified data\.?/i,'.');
        message=message.replace(/\b(?:in|on|from|see)\s+the\s+(?:interactive\s+)?product\s+cards?\s+(?:above|below|shown\s+below)\b/gi,'');
      }
    }
    const turn=AssistantResponseValidator.validate({contract_version:'assistant-turn-v1',kind,message,grounded,intent:routed.decision.intent,confidence:routed.decision.confidence,sales_stage:finalStage,next_action:finalNextAction,policy:{policy_version:'assistant-policy-v1',route:routed.decision.route,sensitive_action_allowed:policy.sensitiveAllowed,fresh_evidence_required:policy.freshEvidence,reason_code:policy.reasonCode},handoff:{requested:handoffRequested,available:handoffAvailable,assigned:false,reason:kind!=='handoff'?'not_requested':policyHandoff?.requested?'policy_required':handoffRequested?'customer_requested':'unavailable',message:handoffMessage},tools:toolResults,diagnostics:{contract_version:'assistant-turn-v1',intent:routed.decision.intent,confidence:routed.decision.confidence,sales_stage:finalStage,next_action:finalNextAction,route:routed.decision.route,provider_calls:attempts.length,retrieval_used:policy.freshEvidence,tool_names:toolResults.map(x=>x.name),tool_results:toolResults.map(x=>({name:x.name,status:x.status,error_code:x.error_code,duration_ms:x.duration_ms})),reason_code:policy.reasonCode}});
    generation={...generation,end_to_end_latency_ms:Math.round(performance.now()-started)};const preferences=SalesStateService.preferenceContext(input.message);const activeProduct=verifiedActiveProduct(input.message,grounded,references);const requestFocus=requestFocusForTurn({answerType:routed.decision.answer_type,scope:routed.decision.scope,product:activeProduct,previous:customerContext.request_focus,kind,message});await SalesStateService.save(input.tenantId,input.conversationId,input.retention,{stage:finalStage,intent:routed.decision.intent,confidence:routed.decision.confidence,nextAction:finalNextAction,customerContext:{...(routed.decision.customer_name?{customer_name:routed.decision.customer_name}:{}),...(preferences||{}),...(activeProduct?{active_product:activeProduct}:{}),...(requestFocus?{request_focus:requestFocus}:{}),...(pendingAlternativeToSave?{pending_alternative:pendingAlternativeToSave}:{pending_alternative:null}),semantic_state:{intent:routed.decision.intent,speech_act:routed.decision.speech_act,answer_type:routed.decision.answer_type,scope:routed.decision.scope,canonical_query:routed.decision.canonical_query||null,locale:responseLocale,conversation_goal:routed.decision.conversation_goal,requested_information:routed.decision.requested_information,missing_information:routed.decision.missing_information,recommended_action:routed.decision.recommended_action,language_style:routed.decision.language_style}}});
    return{turn,references,generation,attempts};
  }
}
