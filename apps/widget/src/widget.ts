const ELEMENT_NAME = 'triplew-chat-widget-v1';
const KEY_PATTERN = /^wpk_[A-Za-z0-9_-]{32}$/;
const CONTRACT = 'widget-v1';
const executedBy = document.currentScript as HTMLScriptElement | null;

type PublicConfig = { contract_version: string; available: boolean; company_name: string; assistant_name: string; default_locale?: string; theme: { primary: string; foreground: string; background: string } };

const styles = `
:host{all:initial!important;display:block!important;position:fixed!important;z-index:2147483000!important;inset:auto 16px 16px auto!important;width:56px!important;height:56px!important;border:0!important;padding:0!important;margin:0!important;background:transparent!important;direction:inherit!important;color-scheme:light dark!important;font-family:system-ui,-apple-system,"Segoe UI",sans-serif!important;font-size:16px!important;line-height:1.4!important;letter-spacing:0!important}
*,*::before,*::after{box-sizing:border-box}button{font:inherit;letter-spacing:0}
.launcher{display:grid;place-items:center;width:56px;height:56px;min-width:56px;min-height:56px;border:2px solid transparent;border-radius:50%;background:var(--triplew-primary,#166534);color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.22);cursor:pointer;transition:transform .16s ease,box-shadow .16s ease}
.launcher:hover{transform:translateY(-1px)}.launcher:focus-visible{outline:3px solid CanvasText;outline-offset:3px}.launcher:disabled{cursor:not-allowed;opacity:.72}.launcher svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.status{position:absolute;right:0;bottom:64px;width:min(280px,calc(100vw - 32px));padding:10px 12px;border:1px solid CanvasText;border-radius:6px;background:Canvas;color:CanvasText;font-size:13px;overflow-wrap:anywhere;box-shadow:0 5px 18px rgba(0,0,0,.18)}
.panel{position:absolute;right:0;bottom:64px;width:min(360px,calc(100vw - 24px));height:min(520px,calc(100vh - 90px));display:flex;flex-direction:column;border:1px solid CanvasText;border-radius:8px;background:Canvas;color:CanvasText;box-shadow:0 8px 28px rgba(0,0,0,.25);overflow:hidden}.panel[hidden]{display:none}.messages{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px}.message{max-width:86%;padding:8px 10px;border:1px solid GrayText;border-radius:6px;white-space:pre-wrap;overflow-wrap:anywhere}.message.customer{align-self:flex-end}.composer{display:flex;gap:8px;padding:10px;border-top:1px solid GrayText}.composer textarea{flex:1;min-height:40px;resize:none;background:Canvas;color:CanvasText;border:1px solid GrayText;padding:8px}.composer button{width:44px;border:1px solid ButtonText;background:ButtonFace;color:ButtonText;border-radius:4px;cursor:pointer}
@media(max-width:480px){:host{right:12px!important;bottom:12px!important;width:52px!important;height:52px!important}.launcher{width:52px;height:52px;min-width:52px;min-height:52px}.status{bottom:60px;width:min(260px,calc(100vw - 24px))}}
@media(prefers-reduced-motion:reduce){.launcher{transition:none}.launcher:hover{transform:none}}
@media(forced-colors:active){.launcher{border-color:ButtonText;background:ButtonFace;color:ButtonText;forced-color-adjust:auto}}
`;

export class TripleWChatWidgetV1 extends HTMLElement {
  #root: ShadowRoot;
  #button: HTMLButtonElement;
  #status: HTMLDivElement;
  #panel: HTMLDivElement;
  #messages: HTMLDivElement;
  #input: HTMLTextAreaElement;
  #send: HTMLButtonElement;
  #abort?: AbortController;
  #config?: PublicConfig;
  #themeSheet?: CSSStyleSheet;
  #key = '';
  #apiOrigin = __WIDGET_API_ORIGIN__;

  constructor() {
    super();
    this.#root = this.attachShadow({ mode: 'closed' });
    let style: HTMLStyleElement | null = null;
    if ('adoptedStyleSheets' in this.#root && 'replaceSync' in CSSStyleSheet.prototype) { const sheet = new CSSStyleSheet(); sheet.replaceSync(styles); this.#root.adoptedStyleSheets = [sheet]; }
    else { style = document.createElement('style'); style.textContent = styles; }
    this.#button = document.createElement('button'); this.#button.className = 'launcher'; this.#button.type = 'button'; this.#button.disabled = true; this.#button.setAttribute('aria-label', 'Chat is loading');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('aria-hidden','true'); svg.setAttribute('viewBox','0 0 24 24');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d','M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z'); svg.appendChild(path); this.#button.appendChild(svg);
    this.#status = document.createElement('div'); this.#status.className = 'status'; this.#status.setAttribute('role', 'status'); this.#status.textContent = 'Loading chat...';
    this.#panel=document.createElement('div');this.#panel.className='panel';this.#panel.hidden=true;this.#panel.setAttribute('role','dialog');
    this.#messages=document.createElement('div');this.#messages.className='messages';this.#messages.setAttribute('aria-live','polite');
    const composer=document.createElement('div');composer.className='composer';this.#input=document.createElement('textarea');this.#input.maxLength=2000;this.#input.setAttribute('aria-label','Message');this.#send=document.createElement('button');this.#send.type='button';this.#send.textContent='Send';this.#send.setAttribute('aria-label','Send message');this.#send.addEventListener('click',this.#sendMessage);this.#input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void this.#sendMessage();}});composer.append(this.#input,this.#send);this.#panel.append(this.#messages,composer);
    if (style) this.#root.appendChild(style); this.#root.append(this.#status, this.#panel, this.#button);
    this.#button.addEventListener('click', this.#bootstrap);
  }

  connectedCallback() {
    this.#key = this.getAttribute('widget-key') || this.getAttribute('data-widget-key') || '';
    const override = this.getAttribute('data-api-origin');
    if (__WIDGET_DEV_OVERRIDE__ && override && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(override)) this.#apiOrigin = override;
    void this.#discover();
  }
  disconnectedCallback() { this.#abort?.abort(); }

  async #discover() {
    this.#abort?.abort(); this.#abort = new AbortController();
    if (!KEY_PATTERN.test(this.#key)) return this.#unavailable('Chat is unavailable.');
    try {
      const response = await fetch(`${this.#apiOrigin}/api/v1/public/widget/config?key=${encodeURIComponent(this.#key)}`, { credentials: 'include', signal: this.#abort.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error();
      const config = await response.json() as PublicConfig;
      if (config.contract_version !== CONTRACT || !config.available) return this.#unavailable('Chat requires an update.');
      this.#config = config;
      this.#button.disabled = false; this.#button.setAttribute('aria-label', `Chat with ${config.assistant_name}`);
      this.#status.textContent = `${config.assistant_name} is available.`;
      if ('adoptedStyleSheets' in this.#root && 'replaceSync' in CSSStyleSheet.prototype) { this.#themeSheet ||= new CSSStyleSheet(); this.#themeSheet.replaceSync(`:host{--triplew-primary:${config.theme.primary}!important}`); this.#root.adoptedStyleSheets = [...this.#root.adoptedStyleSheets.filter(sheet=>sheet!==this.#themeSheet),this.#themeSheet]; }
      window.setTimeout(() => { if (this.isConnected && this.#status.textContent?.endsWith('available.')) this.#status.hidden = true; }, 2500);
    } catch (error) { if ((error as Error).name !== 'AbortError') this.#unavailable('Chat is temporarily unavailable.'); }
  }

  #bootstrap = async () => {
    if (!this.#config) return;
    this.#button.disabled = true; this.#status.hidden = false; this.#status.textContent = 'Starting chat...';
    const storageKey = `triplew:${this.#key.slice(0,12)}`;
    let bootstrapId = sessionStorage.getItem(`${storageKey}:bootstrap`);
    if (!bootstrapId) { bootstrapId = crypto.randomUUID(); sessionStorage.setItem(`${storageKey}:bootstrap`, bootstrapId); }
    const existing = sessionStorage.getItem(`${storageKey}:session`);
    try {
      const response = await fetch(`${this.#apiOrigin}/api/v1/public/widget/session`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', ...(existing ? { Authorization: `WidgetSession ${existing}` } : {}) }, body: JSON.stringify({ widget_key: this.#key, bootstrap_id: bootstrapId }) });
      if (!response.ok) throw new Error();
      const body = await response.json() as { session_token: string };
      sessionStorage.setItem(`${storageKey}:session`, body.session_token);
      const started=await fetch(`${this.#apiOrigin}/api/v1/public/widget/conversations/start`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',Authorization:`WidgetSession ${body.session_token}`},body:JSON.stringify({locale:this.#config?.default_locale||'en'})});
      if(!started.ok)throw new Error(); const startedBody=await started.json() as {conversation:{id:string}}; (this as any).__conversationId=startedBody.conversation.id;this.#panel.hidden=false;this.#button.hidden=true;this.#status.textContent='Chat is ready.';await this.#loadHistory();
    } catch { this.#status.textContent = 'Chat is temporarily unavailable.'; }
    finally { this.#button.disabled = false; }
  };

  #loadHistory=async()=>{const id=(this as any).__conversationId;if(!id)return;try{const storageKey=`triplew:${this.#key.slice(0,12)}`;const token=sessionStorage.getItem(`${storageKey}:session`);const r=await fetch(`${this.#apiOrigin}/api/v1/public/widget/conversations/${id}/messages`,{credentials:'include',headers:{...(token?{Authorization:`WidgetSession ${token}`}:{})}});if(!r.ok)throw new Error();const body=await r.json() as {messages:Array<{role:string,content:string}>};this.#messages.replaceChildren(...body.messages.map(m=>{const el=document.createElement('div');el.className=`message ${m.role}`;el.textContent=m.content;return el;}));this.#messages.scrollTop=this.#messages.scrollHeight;}catch{this.#status.hidden=false;this.#status.textContent='Reconnect to recover chat.';}};
  #sendMessage=async()=>{const content=this.#input.value.trim();const id=(this as any).__conversationId;if(!content||!id)return;this.#send.disabled=true;this.#status.hidden=false;this.#status.textContent='Sending...';try{const storageKey=`triplew:${this.#key.slice(0,12)}`;const token=sessionStorage.getItem(`${storageKey}:session`);const r=await fetch(`${this.#apiOrigin}/api/v1/public/widget/conversations/${id}/messages`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',...(token?{Authorization:`WidgetSession ${token}`}:{})},body:JSON.stringify({operation_id:crypto.randomUUID(),content})});if(!r.ok)throw new Error();this.#input.value='';await this.#loadHistory();this.#status.hidden=true;}catch{this.#status.hidden=false;this.#status.textContent='Message not sent. Retry safely.';}finally{this.#send.disabled=false;}};

  #unavailable(message: string) { this.#button.disabled = true; this.#button.setAttribute('aria-label', message); this.#status.hidden = false; this.#status.textContent = message; }
}

if (!customElements.get(ELEMENT_NAME)) customElements.define(ELEMENT_NAME, TripleWChatWidgetV1);

if (executedBy?.dataset.widgetKey && !document.querySelector(`${ELEMENT_NAME}[data-auto-loader="true"]`)) {
  const element = document.createElement(ELEMENT_NAME);
  element.setAttribute('widget-key', executedBy.dataset.widgetKey);
  element.setAttribute('data-auto-loader', 'true');
  if (__WIDGET_DEV_OVERRIDE__ && executedBy.dataset.apiOrigin) element.setAttribute('data-api-origin', executedBy.dataset.apiOrigin);
  (document.body || document.documentElement).appendChild(element);
}
