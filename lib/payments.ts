import { createPaidJob } from "./team/jobs-store";
import { connectEnabled, connectStripe, testEvent } from "./team/connect-client";
import { queueConnectPayment, queueConnectLoss, updateAccount, drainConnect } from "./team/connect";
import { attributeTeamPayment } from "./team/commissions";
import { creditEarnSale } from "./earn/store";
import { isPartnerOffer, partnerOffers, type PartnerAttribution } from "./acquisition/partner-offers";
import { offers } from "./acquisition/services-config";
import Stripe from "stripe";
import { recordSubscriptionEvent } from "./subscription-events";
import { Pool, type QueryResultRow } from "pg";
import { sendPaidAuditEmail, type PaidAuditNotice } from "./acquisition/intake";

export const paymentStatuses = [
  "pending",
  "paid",
  "failed",
  "expired",
  "refunded",
] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];
export type PaymentRecord = {
  id: string;
  proposalId: string;
  leadId: string;
  kind: "deposit" | "balance";
  status: PaymentStatus;
  amount: number;
  currency: string;
  stripeCheckoutSessionId: string | null;
  stripePaymentIntentId: string | null;
  checkoutUrl: string | null;
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
  failedAt: string | null;
  expiredAt: string | null;
  refundedAt: string | null;
};
export type PaymentContext = {
  proposalId: string;
  leadId: string;
  proposalStatus: string;
  proposalTitle: string;
  total: number;
  amountPaid: number;
  businessName: string;
  email: string;
};
export type Queryable = {
  query(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: QueryResultRow[]; rowCount?: number | null }>;
};
type TransactionDatabase = Queryable & {
  connect?: () => Promise<Queryable & { release(): void }>;
};
let pool: Pool | undefined, stripeClient: Stripe | undefined;
const db = () => {
  if (process.env.VERCEL_ENV === "preview") throw Error("Preview payment database access is disabled.");
  if (!process.env.DATABASE_URL) throw Error("DATABASE_URL is not configured");
  return (pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
  }));
};
export { db as paymentDatabase };
export const stripe = () => {
  if (!process.env.STRIPE_SECRET_KEY)
    throw Error("STRIPE_SECRET_KEY is not configured");
  return (stripeClient ??= new Stripe(process.env.STRIPE_SECRET_KEY));
};
const iso = (v: unknown) =>
  v ? new Date(v as string | number | Date).toISOString() : null;
const map = (r: QueryResultRow): PaymentRecord => ({
  id: r.id,
  proposalId: r.proposal_id,
  leadId: r.lead_id,
  kind: r.kind,
  status: r.status,
  amount: r.amount,
  currency: r.currency,
  stripeCheckoutSessionId: r.stripe_checkout_session_id,
  stripePaymentIntentId: r.stripe_payment_intent_id,
  checkoutUrl: r.checkout_url,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
  paidAt: iso(r.paid_at),
  failedAt: iso(r.failed_at),
  expiredAt: iso(r.expired_at),
  refundedAt: iso(r.refunded_at),
});
export async function getPaymentContext(
  proposalId: string,
  q: Queryable = db(),
) {
  const r = await q.query(
    "select p.id proposal_id,p.lead_id,p.status proposal_status,p.title proposal_title,p.total,p.amount_paid,l.business_name,l.email from crm_proposals p join crm_leads l on l.id=p.lead_id where p.id=$1",
    [proposalId],
  );
  if (!r.rows[0]) return null;
  const x = r.rows[0];
  return {
    proposalId: x.proposal_id,
    leadId: x.lead_id,
    proposalStatus: x.proposal_status,
    proposalTitle: x.proposal_title,
    total: x.total,
    amountPaid: x.amount_paid,
    businessName: x.business_name,
    email: x.email,
  } as PaymentContext;
}
export async function listPayments(proposalId: string, q: Queryable = db()) {
  const r = await q.query(
    "select * from crm_payments where proposal_id=$1 order by created_at desc",
    [proposalId],
  );
  return r.rows.map(map);
}
export function calculatePaymentAmount(
  context: PaymentContext,
  kind: "deposit" | "balance",
  requested?: number,
) {
  if (context.proposalStatus !== "accepted")
    throw Error("PROPOSAL_NOT_ACCEPTED");
  const remaining = context.total - context.amountPaid;
  if (remaining <= 0) throw Error("PROPOSAL_ALREADY_PAID");
  if (kind === "balance") return remaining;
  const amount = requested ?? Math.max(1, Math.round(context.total / 2));
  if (!Number.isInteger(amount) || amount < 1 || amount > remaining)
    throw Error("INVALID_PAYMENT_AMOUNT");
  return amount;
}
export async function createCheckout(
  proposalId: string,
  input: { kind: "deposit" | "balance"; amount?: number },
  origin: string,
  q: Queryable = db(),
  client = stripe(),
  options: { productName?: string; productDescription?: string; submitNote?: string; statementSuffix?: string; successPath?: string; cancelPath?: string; collectName?: boolean; offer?: string; attribution?: PartnerAttribution; mode?: "payment" | "subscription" } = {},
) {
  const context = await getPaymentContext(proposalId, q);
  if (!context) throw Error("PROPOSAL_NOT_FOUND");
  const amount = calculatePaymentAmount(context, input.kind, input.amount),
    existing = await q.query(
      "select * from crm_payments where proposal_id=$1 and kind=$2 and amount=$3 and status='pending' and checkout_url is not null order by created_at desc limit 1",
      [proposalId, input.kind, amount],
    );
  if (existing.rows[0]) return map(existing.rows[0]);
  const id = crypto.randomUUID();
  await q.query(
    "insert into crm_payments(id,proposal_id,lead_id,kind,amount) values($1,$2,$3,$4,$5)",
    [id, proposalId, context.leadId, input.kind, amount],
  );
  try {
    const session = await client.checkout.sessions.create(
      {
        mode: options.mode ?? "payment",
        customer_email: context.email || undefined,
        ...(options.collectName ? { custom_fields: [{ key: "buyer_name", label: { type: "custom" as const, custom: "Name" }, type: "text" as const }] } : {}),
        ...(options.submitNote ? { custom_text: { submit: { message: options.submitNote } } } : {}),
        client_reference_id: proposalId,
        line_items: [
          {
            price_data: {
              currency: "usd",
              unit_amount: amount,
              ...(options.mode === "subscription" ? { recurring: { interval: "month" as const } } : {}),
              product_data: {
                name: options.productName ?? `${input.kind === "deposit" ? "Deposit" : "Remaining balance"}: ${context.proposalTitle}`,
                ...(options.productDescription ? { description: options.productDescription } : {}),
              },
            },
            quantity: 1,
          },
        ],
        metadata: {
          ...options.attribution,
          ...(options.offer ? { offer: options.offer } : {}),
          paymentId: id,
          proposalId,
          leadId: context.leadId,
          kind: input.kind,
        },
        ...(options.mode === "subscription" ? { subscription_data: { metadata: { ...options.attribution, offer: options.offer ?? "", paymentId: id, proposalId, leadId: context.leadId, kind: input.kind } } } : { payment_intent_data: {
          ...(options.statementSuffix ? { statement_descriptor_suffix: options.statementSuffix } : {}),
          metadata: {
            ...options.attribution,
            ...(options.offer ? { offer: options.offer } : {}),
            paymentId: id,
            proposalId,
            leadId: context.leadId,
            kind: input.kind,
          },
        } }),
        success_url: `${origin}${options.successPath ?? "/payment/success?session_id={CHECKOUT_SESSION_ID}"}`,
        cancel_url: `${origin}${options.cancelPath ?? `/payment/cancelled?proposal=${proposalId}`}`,
      },
      { idempotencyKey: `crm-payment-${id}` },
    );
    const r = await q.query(
      "update crm_payments set stripe_checkout_session_id=$1,checkout_url=$2,updated_at=now() where id=$3 returning *",
      [session.id, session.url, id],
    );
    await syncPaymentSummary(proposalId, context.leadId, q);
    return map(r.rows[0]);
  } catch (error) {
    await q.query(
      "update crm_payments set status='failed',failed_at=now(),updated_at=now() where id=$1",
      [id],
    );
    throw error;
  }
}
async function syncPaymentSummary(
  proposalId: string,
  leadId: string,
  q: Queryable,
) {
  const totals = await q.query(
      "select coalesce(sum(amount) filter(where status='paid'),0)::int paid,bool_or(status='pending') pending,bool_or(status='pending' and kind='balance') balance_pending,bool_or(status='refunded') refunded from crm_payments where proposal_id=$1",
      [proposalId],
    ),
    proposal = await q.query("select total from crm_proposals where id=$1", [
      proposalId,
    ]),
    x = totals.rows[0],
    total = Number(proposal.rows[0]?.total ?? 0),
    paid = Number(x.paid),
    status =
      x.refunded && paid === 0
        ? "refunded"
        : paid >= total && total > 0
          ? "paid"
          : x.balance_pending
            ? "balance_pending"
            : paid > 0
            ? "deposit_paid"
            : x.pending
              ? "deposit_pending"
              : "failed";
  await q.query(
    "update crm_proposals set amount_paid=$1,payment_status=$2,updated_at=now() where id=$3",
    [paid, status, proposalId],
  );
  await q.query(
    "update crm_leads set payment_status=$1,updated_at=now() where id=$2",
    [status, leadId],
  );
}
export async function processStripeEvent(
  event: Stripe.Event,
  database: TransactionDatabase = db(),
  notify = sendPaidAuditEmail,
  connectClient: Stripe | undefined = connectEnabled() ? connectStripe() : undefined,
) {
  if (connectClient) testEvent(event);
  // Pool.query cannot keep a transaction on one connection.
  const connection = database.connect ? await database.connect() : undefined;
  const q = connection ?? database;
  let notice: PaidAuditNotice | undefined;
  try {
    await q.query("begin");
    await q.query(
      "insert into stripe_webhook_events(event_id,event_type) values($1,$2) on conflict do nothing",
      [event.id, event.type],
    );
    const existing = await q.query(
      "select processed_at from stripe_webhook_events where event_id=$1 for update",
      [event.id],
    );
    if (existing.rows[0]?.processed_at) {
      await q.query("commit");
      if (connectClient) await drainConnect(database as Pool, connectClient);
      return { duplicate: true };
    }
    await recordSubscriptionEvent(event, q, Boolean(connectClient));
    if (connectClient) {
      await queueConnectLoss(q, event);
      if (event.type === "account.updated") await updateAccount(q, (event.data.object as Stripe.Account).id, connectClient);
    }
    const object = event.data.object as Stripe.Checkout.Session | Stripe.Charge,
      paymentId = "metadata" in object ? object.metadata?.paymentId : undefined;
    let payment: QueryResultRow | undefined;
    if (paymentId) {
      const found = await q.query("select * from crm_payments where id=$1 for update", [
        paymentId,
      ]);
      payment = found.rows[0];
    } else if ("payment_intent" in object && object.payment_intent) {
      const found = await q.query(
        "select * from crm_payments where stripe_payment_intent_id=$1 for update",
        [
          typeof object.payment_intent === "string"
            ? object.payment_intent
            : object.payment_intent.id,
        ],
      );
      payment = found.rows[0];
    }
    if (payment && event.type !== "customer.subscription.deleted" && event.type !== "invoice.paid") {
      // Serialize summaries even when different payments belong to one proposal.
      await q.query("select id from crm_proposals where id=$1 for update", [payment.proposal_id]);
      if (
        [
          "checkout.session.completed",
          "checkout.session.async_payment_succeeded",
        ].includes(event.type)
      ) {
        const session = object as Stripe.Checkout.Session;
        if (session.payment_status === "paid") {
          const offer = session.metadata?.offer ?? "";
          if (isPartnerOffer(offer)) {
            const config = partnerOffers[offer];
            if (session.mode !== config.mode || session.amount_total !== config.amount || session.currency !== "usd" || payment.amount !== config.amount || payment.currency !== "usd" || payment.stripe_checkout_session_id !== session.id || session.metadata?.leadId !== payment.lead_id || session.metadata?.proposalId !== payment.proposal_id) throw Error("PARTNER_CHECKOUT_MISMATCH");
          }
          if (session.mode === "subscription") {
            const amount = offer === "care" ? partnerOffers.care.amount : offer === "monthly_support" ? offers.monthly_support.amount : null;
            if (!amount || session.amount_total !== amount || session.currency !== "usd" || payment.amount !== amount || payment.stripe_checkout_session_id !== session.id || !session.subscription) throw Error("SUBSCRIPTION_CHECKOUT_MISMATCH");
          }
          const updated = await q.query(
            "update crm_payments set status='paid',stripe_payment_intent_id=$1,paid_at=coalesce(paid_at,now()),updated_at=now() where id=$2 and status not in ('paid','refunded') returning id",
            [
              typeof session.payment_intent === "string"
                ? session.payment_intent
                : null,
              payment.id,
            ],
          );
          if (updated.rows[0]) await attributeTeamPayment(q, payment.id, session.metadata);
          if (updated.rows[0]) await creditEarnSale(q, payment.id, session.metadata, session.customer_details?.email || session.customer_email || "");
          if (connectClient) await queueConnectPayment(q, payment.id, "checkout", session.id);
          // A lesson is a call, not a website job: no job, and no "send us site access" email.
          if (updated.rows[0] && offer !== "personal_lesson") await createPaidJob(q, payment.id, offer, session.customer_details?.email || session.customer_email || "", session.custom_fields?.find(field => field.key === "buyer_name")?.text?.value || session.customer_details?.name || "");
          if (updated.rows[0] && isPartnerOffer(offer) && session.metadata?.deal &&
              (await q.query("select to_regclass('public.team_owner_alerts') present")).rows[0]?.present) {
            const team = (await q.query(`select l.business,p.email from team_payment_attributions a join team_deals d on d.id=a.deal_id join team_leads l on l.id=d.lead_id cross join team_partners p where a.payment_id=$1 and p.role='owner' and p.active order by p.created_at limit 1`,[payment.id])).rows[0];
            if (team) {
              const reserved = await q.query("insert into stripe_webhook_events(event_id,event_type,processing_error) values($1,'internal.audit_paid_notification','dispatch reserved; delivery not confirmed') on conflict do nothing returning event_id",[`paid-audit:${payment.id}`]);
              if (reserved.rows[0]) notice={paymentId:payment.id,leadId:payment.lead_id,bookingSubmitted:false,name:'',email:'',offer,team:{business:team.business,ownerEmail:team.email}};
            }
          }
          if (updated.rows[0] && session.mode === "subscription") {
            const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription!.id;
            await q.query("update crm_leads set name=case when name='' then $1 else name end,email=$2,internal_notes=concat_ws(E'\\n',nullif(internal_notes,''),$3::text),updated_at=now() where id=$4", [session.custom_fields?.find(field => field.key === "buyer_name")?.text?.value || session.customer_details?.name || "", session.customer_details?.email || session.customer_email || "", `Subscription started: ${subscriptionId}; ${offer === "care" ? partnerOffers.care.terms : offers.monthly_support.terms}`, payment.lead_id]);
          }
          if (updated.rows[0] && isPartnerOffer(offer) && session.mode !== "subscription") {
            await q.query("update crm_leads set name=case when name='' then $1 else name end,email=$2,updated_at=now() where id=$3", [session.custom_fields?.find(field => field.key === "buyer_name")?.text?.value || session.customer_details?.name || "", session.customer_details?.email || session.customer_email || "", payment.lead_id]);
          }
          if (updated.rows[0] && Object.hasOwn(offers, offer) &&
              payment.amount === offers[offer as keyof typeof offers].amount && payment.currency === "usd" &&
              payment.stripe_checkout_session_id === session.id) {
            const lead = await q.query("select notes from crm_leads where id=$1 and service_interest=$2", [payment.lead_id, session.metadata!.offer]);
            if (lead.rows[0]) {
              // A durable per-payment reservation makes dispatch at most once,
              // including different Stripe event IDs and retries after a crash.
              const reserved = await q.query(
                "insert into stripe_webhook_events(event_id,event_type,processing_error) values($1,'internal.audit_paid_notification','dispatch reserved; delivery not confirmed') on conflict do nothing returning event_id",
                [`paid-audit:${payment.id}`],
              );
              if (reserved.rows[0]) notice = {
                paymentId: payment.id, leadId: payment.lead_id, offer: session.metadata!.offer,
                bookingSubmitted: Boolean(lead.rows[0].notes),
                name: session.custom_fields?.find(field => field.key === "buyer_name")?.text?.value || session.customer_details?.name || "",
                email: session.customer_details?.email || session.customer_email || "",
              };
            }
          }
        }
      } else if (event.type === "checkout.session.async_payment_failed")
        await q.query(
          "update crm_payments set status='failed',failed_at=now(),updated_at=now() where id=$1 and status='pending'",
          [payment.id],
        );
      else if (event.type === "checkout.session.expired")
        await q.query(
          "update crm_payments set status='expired',expired_at=now(),updated_at=now() where id=$1 and status='pending'",
          [payment.id],
        );
      else if (event.type === "charge.refunded" && (!connectClient || (object as Stripe.Charge).amount_refunded >= (object as Stripe.Charge).amount))
        await q.query(
          "update crm_payments set status='refunded',refunded_at=now(),updated_at=now() where id=$1",
          [payment.id],
        );
      await syncPaymentSummary(payment.proposal_id, payment.lead_id, q);
    }
    await q.query(
      "update stripe_webhook_events set processed_at=now(),processing_error=null where event_id=$1",
      [event.id],
    );
    await q.query("commit");
  } catch (error) {
    await q.query("rollback");
    throw error;
  } finally {
    connection?.release();
  }
  if (connectClient) await drainConnect(database as Pool, connectClient);
  // Dispatch only after payment/event commit. Never hold a DB transaction over
  // email I/O or roll back a paid payment because the mail provider is down.
  // An ambiguous/crashed send is retained for manual reconciliation, not resent.
  if (notice) {
    let error: string | null = null;
    try {
      const delivery = await notify(notice);
      if (!delivery.ok) error = `Paid audit email: ${delivery.reason}`;
    } catch { error = "Paid audit email: delivery uncertain"; }
    try {
      await database.query(
        "update stripe_webhook_events set processed_at=case when $1::text is null then now() else null end,processing_error=$1 where event_id=$2",
        [error, `paid-audit:${notice.paymentId}`],
      );
    } catch { error = "Paid audit email: unable to record delivery outcome"; }
    if (error) console.error(error, { paymentId: notice.paymentId });
  }
  return { duplicate: false };
}
