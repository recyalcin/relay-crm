import { test, expect } from '@playwright/test';

test.beforeEach(async({page})=>{
  // Only the remote model is mocked. Real AiConnect UI, approval policy,
  // browser MCP transport, Express server and domain operations run normally.
  await page.addInitScript(()=>{
    const wallet={
      isAIWallet:true,host:'extension',onLink:()=>()=>undefined,
      request:async(method:string,params:unknown,onEvent?:(event:unknown)=>void)=>{
        if(method==='status')return {connected:true,providerName:'Test AI',model:'test-model'};
        if(method!=='chat')return {};
        onEvent?.({kind:'start',providerName:'Test AI',model:'test-model'});
        const request=params as {messages?:{role:string,content:unknown}[]};
        const messages=request.messages??[];
        const last=messages.at(-1);
        if(last?.role==='tool'){
          const content='Tool result received.';
          onEvent?.({kind:'text',delta:content});
          return {message:{role:'assistant',content},finishReason:'stop',model:'test-model'};
        }
        return {message:{role:'assistant',content:'',toolCalls:[{id:'call-move',name:'move_deal',arguments:{dealId:'d4',stage:'Won'}}]},finishReason:'toolCalls',model:'test-model'};
      }
    };
    Object.assign(window,{aiwallet:wallet});
  });
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Sales pipeline'})).toBeVisible();
});
test('AI action waits for approval, then changes the deal and records an audit event',async({page})=>{
  await page.getByText('Move Cedar & Co. to Won',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Approve',exact:true})).toBeVisible();
  await expect(page.getByTestId('d4').locator('select')).toHaveValue('Proposal');
  await page.getByRole('button',{name:'Approve',exact:true}).click();
  await expect(page.getByTestId('d4').locator('select')).toHaveValue('Won');
  await expect(page.getByText('Cedar & Co.: Proposal → Won',{exact:true})).toBeVisible();
});
test('declining an AI action leaves the deal unchanged',async({page})=>{
  await page.getByText('Move Cedar & Co. to Won',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Approve',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Decline',exact:true}).click();
  await expect(page.getByText('Tool result received.',{exact:true})).toBeVisible();
  await expect(page.getByTestId('d4').locator('select')).toHaveValue('Proposal');
  await expect(page.getByText('Cedar & Co.: Proposal → Won',{exact:true})).toHaveCount(0);
});
