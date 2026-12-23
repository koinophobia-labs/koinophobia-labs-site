import test from 'node:test';
import assert from 'node:assert/strict';
import {Environment,type JWSTransactionDecodedPayload as Transaction} from '@apple/app-store-server-library';
import {verifyEvent,type AppleServices,type VerifiedEvent} from '../lib/appstore/apple';
import {apps,type AppConfig} from '../lib/appstore/config';
import {chooseRule,type EarningRule} from '../lib/appstore/earning-rules';
import {calculate,eligibility,type NetProceeds} from '../lib/appstore/money';
import {publishedProceeds} from '../lib/appstore/published-proceeds';

// Mirrors the production seed in db/024_appstore_earning_rules.sql.
const messiahCode:EarningRule={id:'messiah-code',partner:'messiah',earningType:'affiliate_commission',appIds:null,attributionType:'verified_code',partnerBasisPoints:2500,costDeduction:'0',active:true};
const messiahShare:EarningRule={...messiahCode,id:'messiah-saiikhotic',earningType:'revenue_share',appIds:[6831629900,6832131528],attributionType:'all_sales',partnerBasisPoints:6000};
const rules=[messiahCode,messiahShare];
const fx={currency:'USD',usdPerUnit:'1',date:'2026-11-20',source:'fictional USD identity'};
const FAI_OLD='SAIIKHOTIC 10 percent first month';
const FAI_LIVE='SAIIKHOTIC FAI monthly 3.99 first month';
const YEAR='SAIIKHOTICYEAR 10 percent first year';
const YEAR_ONE_TIME='SAIIKHOTICYEAR 10 percent one-time';
// 2026-12-09: the 25/15 offers replaced the 10% ones; the codes moved to these.
const MONTH25='SAIIKHOTIC 25 percent first month';
const YEAR15='SAIIKHOTICYEAR 15 percent first year';
const YEAR15_ONE_TIME='SAIIKHOTICYEAR 15 percent one-time';
const purchase=Date.parse('2026-11-20T12:00:00Z');
const appleType={subscription:'Auto-Renewable Subscription',one_time:'Non-Consumable',non_renewing:'Non-Renewing Subscription',consumable:'Consumable'} as const;

function configured(key:string):AppConfig {
  const app=apps().find(a=>a.key===key);
  assert.ok(app,key+' is configured');
  return app;
}
function sale(app:AppConfig,productId:string,offer?:string,price=3990):Transaction {
  const product=app.products?.find(p=>p.id===productId);
  const kind=product?.kind||'subscription';
  return {bundleId:app.bundleId,environment:Environment.PRODUCTION,transactionId:productId+'-sale',originalTransactionId:productId+'-sale',productId,
    purchaseDate:purchase,signedDate:purchase,price,currency:'USD',storefront:'USA',inAppOwnershipType:'PURCHASED',type:appleType[kind],
    ...(offer?{offerType:3,offerIdentifier:offer,...(kind==='subscription'?{offerDiscountType:'PAY_AS_YOU_GO'}:{})}:{})};
}
// Apple-signed notification and API lookup are stubbed; the decoded payload is what Apple sends.
async function verify(app:AppConfig,t:Transaction) {
  const type=t.type==='Auto-Renewable Subscription'?'SUBSCRIBED':'ONE_TIME_CHARGE';
  const n={notificationUUID:t.transactionId+'-uuid',notificationType:type,data:{bundleId:app.bundleId,appAppleId:app.appAppleId,environment:Environment.PRODUCTION,signedTransactionInfo:'embedded'}};
  const service={verifier:{verifyAndDecodeNotification:async()=>n,verifyAndDecodeTransaction:async()=>t},
    client:{getTransactionInfo:async()=>({signedTransactionInfo:'lookup'}),getTransactionHistory:async()=>({signedTransactions:[],hasMore:false})}};
  const signed='header.'+Buffer.from(JSON.stringify(n)).toString('base64url')+'.signature';
  return verifyEvent(signed,apps(),()=>service as unknown as AppleServices);
}
function basis(t:Transaction,app:AppConfig,amount:string):NetProceeds {
  return {transactionId:t.transactionId!,app:app.key,productId:t.productId!,storefront:'USA',currency:'USD',priceMilliunits:t.price!,purchaseDate:t.purchaseDate!,amount,appleBasisPoints:null,source:'fictional Apple proceeds',verifiedAt:new Date().toISOString(),basis:'provisional_published_proceeds'};
}
async function assertMessiah25(key:string,productId:string,offer:string) {
  const app=configured(key);
  const t=sale(app,productId,offer);
  const e=await verify(app,t);
  assert.equal(e.attribution?.offer,offer,`${key} ${productId}`);
  assert.equal(eligibility(e),null);
  const rule=chooseRule(e,rules);
  assert.equal(rule?.id,'messiah-code');
  assert.equal(rule?.partnerBasisPoints,2500);
  assert.equal(calculate(basis(t,app,'3.39'),fx,rule).exactUsd,'0.8475');
  return e;
}
// Records which App Store Connect price paths proceeds verification reads.
async function proceedsPaths(e:VerifiedEvent) {
  const paths:string[]=[];
  await publishedProceeds(e,async path=>{paths.push(path);return path.includes('/iapPriceSchedule')?{data:{id:'schedule',type:'inAppPurchasePriceSchedules'}}:{data:[]};});
  return paths;
}

test('FAI monthly sale on the live SAIIKHOTIC offer is attributed to Messiah at 25% and priced from that offer',async()=>{
  const e=await assertMessiah25('forget-about-it','com.koinophobialabs.forgetaboutit.plus.monthly',MONTH25);
  const paths=await proceedsPaths(e);
  assert.ok(paths.includes('/v1/subscriptionOfferCodes/e6f9a628-c82f-4dae-a7d5-ea6f530e11ee/prices?include=subscriptionPricePoint,territory&limit=200'));
});

test("It's a Date monthly sale on SAIIKHOTIC is attributed to Messiah at 25% and priced from its offer",async()=>{
  const e=await assertMessiah25('its-a-date','com.koinophobialabs.itsadate.plus.monthly',MONTH25);
  assert.ok((await proceedsPaths(e)).some(p=>p.startsWith('/v1/subscriptionOfferCodes/72de09d9-679d-4455-b7a7-ce8a83a80dd8/prices')));
});

test("Messiah's own free year of It's a Date earns nothing",async()=>{
  const app=configured('its-a-date');
  const e=await verify(app,sale(app,'com.koinophobialabs.itsadate.plus.yearly','Messiah creator access 2026-12',0));
  assert.equal(e.attribution,undefined);
  assert.equal(chooseRule(e,rules),undefined);
});

test('FAI keeps the previous live offer name so older sales still match',async()=>{
  const app=configured('forget-about-it');
  assert.ok(app.offerIdentifiers.includes(FAI_LIVE));
  assert.equal((await verify(app,sale(app,'com.koinophobialabs.forgetaboutit.plus.monthly',FAI_LIVE))).attribution?.offer,FAI_LIVE);
});

test('FAI keeps its expired offer name so older sales still match',async()=>{
  const app=configured('forget-about-it');
  assert.ok(app.offerIdentifiers.includes(FAI_OLD));
  assert.equal((await verify(app,sale(app,'com.koinophobialabs.forgetaboutit.plus.monthly',FAI_OLD))).attribution?.offer,FAI_OLD);
});

const yearOffers=[
  ['forget-about-it','com.koinophobialabs.forgetaboutit.plus.annual',YEAR15,'/v1/subscriptionOfferCodes/bb74055d-8d90-4c5a-a252-33039835a23d/prices'],
  ['trendi','app.aic.mobile.trendi.pro.annual',YEAR15,'/v1/subscriptionOfferCodes/d43006d2-b1ea-48d0-9eed-e4f4fd1cc6f4/prices'],
  ['teachers-pet','com.koinophobia.teacherspet.family.annual',YEAR15,'/v1/subscriptionOfferCodes/84bae4bc-b34b-49e1-a8a4-f6cace86aa7e/prices'],
  ['its-a-date','com.koinophobialabs.itsadate.plus.yearly',YEAR15,'/v1/subscriptionOfferCodes/65c76175-aaec-46e5-901e-5ea006561480/prices'],
  ['way-in','com.koinophobialabs.careerapp.career_pass_30',YEAR15_ONE_TIME,'/v1/inAppPurchaseOfferCodes/f83e895b-9109-4e48-a580-19a5a3442af4/prices'],
  ['preaching-to-the-choir','com.koinophobialabs.PreachingToTheChoir.keeper.lifetime',YEAR15_ONE_TIME,'/v1/inAppPurchaseOfferCodes/4a8be080-02fc-427e-87ff-2a4bbc9c7084/prices'],
] as const;
for (const [key,productId,offer,pricePath] of yearOffers) {
  test(`SAIIKHOTICYEAR sale on ${key} ${productId} is attributed to Messiah at 25%`,async()=>{
    const e=await assertMessiah25(key,productId,offer);
    assert.ok((await proceedsPaths(e)).some(p=>p.startsWith(pricePath)),'proceeds read from '+pricePath);
  });
}

test('Preaching to the Choir annual has no redeemable SAIIKHOTICYEAR code and is not attributed',async()=>{
  const app=configured('preaching-to-the-choir');
  assert.ok(!app.offerIdentifiers.includes(YEAR));
  assert.ok(!app.offerIdentifiers.includes(YEAR15));
  const e=await verify(app,sale(app,'com.koinophobialabs.PreachingToTheChoir.keeper.annual',YEAR));
  assert.equal(e.attribution,undefined);
  assert.equal(eligibility(e),'not_attributed');
  assert.equal(chooseRule(e,rules),undefined);
});

test('one-time offers must be on the matching Apple purchase type',async()=>{
  const app=configured('way-in');
  const pass=sale(app,'com.koinophobialabs.careerapp.career_pass_30',YEAR15_ONE_TIME);
  assert.equal((await verify(app,{...pass,type:'Non-Consumable'})).attribution,undefined);
});

test('a sale without an offer code is not attributed',async()=>{
  for (const [key,productId] of [['forget-about-it','com.koinophobialabs.forgetaboutit.plus.monthly'],...yearOffers.map(([k,p])=>[k,p])]) {
    const app=configured(key);
    const e=await verify(app,sale(app,productId));
    assert.equal(e.attribution,undefined,productId);
    assert.equal(eligibility(e),'not_attributed',productId);
    assert.equal(chooseRule(e,rules),undefined,productId);
  }
});

test('a SAIIKHOTICYEAR name is not accepted on an app it was not added to',async()=>{
  const app=configured('old-dog');
  const e=await verify(app,sale(app,'com.koinophobia.olddog.unlock',YEAR15_ONE_TIME));
  assert.equal(e.attribution,undefined);
  assert.equal(eligibility(e),'not_attributed');
});
