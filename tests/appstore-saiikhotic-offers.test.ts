import test from 'node:test';
import assert from 'node:assert/strict';
import {Environment,type JWSTransactionDecodedPayload as Transaction} from '@apple/app-store-server-library';
import {verifyEvent,type AppleServices} from '../lib/appstore/apple';
import {apps,type AppConfig} from '../lib/appstore/config';
import {chooseRule,type EarningRule} from '../lib/appstore/earning-rules';
import {calculate,eligibility,type NetProceeds} from '../lib/appstore/money';

// Mirrors the production seed in db/024_appstore_earning_rules.sql.
const messiahCode:EarningRule={id:'messiah-code',partner:'messiah',earningType:'affiliate_commission',appIds:null,attributionType:'verified_code',partnerBasisPoints:2500,costDeduction:'0',active:true};
const messiahShare:EarningRule={...messiahCode,id:'messiah-saiikhotic',earningType:'revenue_share',appIds:[6831629900,6832131528],attributionType:'all_sales',partnerBasisPoints:6000};
const rules=[messiahCode,messiahShare];
const fx={currency:'USD',usdPerUnit:'1',date:'2026-11-20',source:'fictional USD identity'};
const FAI_LIVE='SAIIKHOTIC FAI monthly 3.99 first month';
const YEAR='SAIIKHOTICYEAR 10 percent first year';
const YEAR_ONE_TIME='SAIIKHOTICYEAR 10 percent one-time';
const purchase=Date.parse('2026-11-20T12:00:00Z');

function configured(key:string):AppConfig {
  const app=apps().find(a=>a.key===key);
  assert.ok(app,key+' is configured');
  return app;
}
function sale(app:AppConfig,offer?:string,price=3990):Transaction {
  const product=app.products![0];
  const oneTime=product.kind==='one_time';
  return {bundleId:app.bundleId,environment:Environment.PRODUCTION,transactionId:app.key+'-sale',originalTransactionId:app.key+'-sale',productId:product.id,
    purchaseDate:purchase,signedDate:purchase,price,currency:'USD',storefront:'USA',inAppOwnershipType:'PURCHASED',
    type:oneTime?'Non-Consumable':'Auto-Renewable Subscription',
    ...(offer?{offerType:3,offerIdentifier:offer,...(oneTime?{}:{offerDiscountType:'PAY_AS_YOU_GO'})}:{})};
}
// Apple-signed notification and API lookup are stubbed; the decoded payload is what Apple sends.
async function verify(app:AppConfig,t:Transaction) {
  const type=t.type==='Non-Consumable'?'ONE_TIME_CHARGE':'SUBSCRIBED';
  const n={notificationUUID:t.transactionId+'-uuid',notificationType:type,data:{bundleId:app.bundleId,appAppleId:app.appAppleId,environment:Environment.PRODUCTION,signedTransactionInfo:'embedded'}};
  const service={verifier:{verifyAndDecodeNotification:async()=>n,verifyAndDecodeTransaction:async()=>t},
    client:{getTransactionInfo:async()=>({signedTransactionInfo:'lookup'}),getTransactionHistory:async()=>({signedTransactions:[],hasMore:false})}};
  const signed='header.'+Buffer.from(JSON.stringify(n)).toString('base64url')+'.signature';
  return verifyEvent(signed,apps(),()=>service as unknown as AppleServices);
}
function basis(t:Transaction,app:AppConfig,amount:string):NetProceeds {
  return {transactionId:t.transactionId!,app:app.key,productId:t.productId!,storefront:'USA',currency:'USD',priceMilliunits:t.price!,purchaseDate:t.purchaseDate!,amount,appleBasisPoints:null,source:'fictional Apple proceeds',verifiedAt:new Date().toISOString(),basis:'provisional_published_proceeds'};
}

test('FAI sale on the live SAIIKHOTIC offer is attributed to Messiah at 25%',async()=>{
  const app=configured('forget-about-it');
  const t=sale(app,FAI_LIVE);
  const e=await verify(app,t);
  assert.equal(e.attribution?.offer,FAI_LIVE);
  assert.equal(eligibility(e),null);
  const rule=chooseRule(e,rules);
  assert.equal(rule?.id,'messiah-code');
  assert.equal(rule?.partnerBasisPoints,2500);
  assert.equal(calculate(basis(t,app,'3.39'),fx,rule).exactUsd,'0.8475');
});

test('FAI keeps its expired offer name so older sales still match',async()=>{
  const app=configured('forget-about-it');
  assert.ok(app.offerIdentifiers.includes('SAIIKHOTIC 10 percent first month'));
  assert.equal((await verify(app,sale(app,'SAIIKHOTIC 10 percent first month'))).attribution?.offer,'SAIIKHOTIC 10 percent first month');
});

for (const [key,offer] of [['forget-about-it',YEAR],['trendi',YEAR],['teachers-pet',YEAR],['preaching-to-the-choir',YEAR],['way-in',YEAR_ONE_TIME]] as const) {
  test(`SAIIKHOTICYEAR sale on ${key} (${offer}) is attributed to Messiah`,async()=>{
    const app=configured(key);
    const e=await verify(app,sale(app,offer));
    assert.equal(e.attribution?.offer,offer);
    assert.equal(eligibility(e),null);
    assert.equal(chooseRule(e,rules)?.id,'messiah-code');
  });
}

test('Preaching to the Choir lists both SAIIKHOTICYEAR offer names',()=>{
  const app=configured('preaching-to-the-choir');
  assert.ok(app.offerIdentifiers.includes(YEAR));
  assert.ok(app.offerIdentifiers.includes(YEAR_ONE_TIME));
});

test('a sale without an offer code is not attributed',async()=>{
  for (const key of ['forget-about-it','trendi','teachers-pet','preaching-to-the-choir','way-in']) {
    const app=configured(key);
    const e=await verify(app,sale(app));
    assert.equal(e.attribution,undefined,key);
    assert.equal(eligibility(e),'not_attributed',key);
    assert.equal(chooseRule(e,rules),undefined,key);
  }
});

test('a SAIIKHOTICYEAR name is not accepted on an app it was not added to',async()=>{
  const app=configured('old-dog');
  const e=await verify(app,sale(app,YEAR_ONE_TIME));
  assert.equal(e.attribution,undefined);
  assert.equal(eligibility(e),'not_attributed');
});
