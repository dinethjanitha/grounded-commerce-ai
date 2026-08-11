import { expect,test } from '@playwright/test';

test.beforeEach(async({page})=>{
 await page.route('https://api.example.com/api/v1/public/widget/config**',route=>route.fulfill({status:200,headers:{'access-control-allow-origin':'http://127.0.0.1:4175','access-control-allow-credentials':'true','content-type':'application/json'},body:JSON.stringify({contract_version:'widget-v1',available:true,company_name:'Test Company',assistant_name:'Test Assistant',theme:{primary:'#166534',foreground:'#111827',background:'#ffffff'}})}));
});

test('isolates the launcher from hostile CSS and duplicate loading',{tag:'@widget'},async({page},testInfo)=>{
 const consoleErrors:string[]=[];page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text())});
 await page.goto('http://127.0.0.1:4175/hostile-host.html');
 const host=page.locator('triplew-chat-widget-v1[data-auto-loader="true"]');await expect(host).toBeVisible();
 const box=await host.boundingBox();const expected=testInfo.project.name==='mobile-chrome'?52:56;expect(box?.width).toBe(expected);expect(box?.height).toBe(expected);
 await page.keyboard.press('Tab');expect(await page.evaluate(()=>document.activeElement?.tagName)).toBe('TRIPLEW-CHAT-WIDGET-V1');
 const request=page.waitForRequest(value=>value.url().endsWith('/api/v1/public/widget/session'));await host.click({position:{x:expected/2,y:expected/2}});await request;
 await page.evaluate(()=>{const script=document.createElement('script');script.src='/widget.js';script.dataset.widgetKey='wpk_00000000000000000000000000000000';document.body.append(script)});
 await expect(page.locator('triplew-chat-widget-v1[data-auto-loader="true"]')).toHaveCount(1);
 expect(consoleErrors.filter(value=>/content security policy|refused to apply style/i.test(value))).toEqual([]);
});

test('keeps a stable mobile launcher',{tag:'@widget'},async({page})=>{
 await page.setViewportSize({width:360,height:640});await page.goto('http://127.0.0.1:4175/hostile-host.html');
 const host=page.locator('triplew-chat-widget-v1[data-auto-loader="true"]');await expect(host).toBeVisible();const box=await host.boundingBox();expect(box?.width).toBe(52);expect(box?.height).toBe(52);
});
