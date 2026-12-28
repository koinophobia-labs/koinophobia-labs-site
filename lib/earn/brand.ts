// Sales made by Way In sellers carry the Way In name. Every place a buyer pays or gets a receipt
// also says who does the work, so the two names never look like a mystery charge.
const CODE = /^wi-[a-z2-9]{8}$/;
export const isWayInSale = (refs: { partner?: string; deal?: string } | null | undefined) => Boolean(refs?.partner && !refs.deal && CODE.test(refs.partner));
export const WORK_BY = "Way In is run by Koinophobia Labs, who does the work.";
// Card statements read "<account prefix>* WAY IN". Ten characters or fewer always fits.
export const STATEMENT_SUFFIX = "WAY IN";
