import { chatCompletion } from './openai.js';
import { config } from '../config/index.js';

// ---------------------------------------------------------------------------------------------
// Two kinds of calls, each with its own instructions:
//   creditor calls (default)       our executive <-> a creditor (bank / NBFC / app / recovery)
//   client calls (CC_SD, CC_SML)   our executive <-> our own client (customer care)
// Which departments are client calls: CLIENT_CALL_DEPARTMENTS in .env (default CC_SD,CC_SML).
// ---------------------------------------------------------------------------------------------

const norm = (t) => String(t || '').trim().toLowerCase();
export function isClientCall(department) {
    return Boolean(department) && config.clientCallDepartments.map(norm).includes(norm(department));
}

// ===== Creditor calls =====
export const ROLES = `Our company is a debt-settlement firm in India. Our EXECUTIVE calls on behalf of OUR CLIENT
(a borrower who has signed up with us). The person on the other side is usually a CREDITOR:
a bank, NBFC or loan app, its collection / recovery department or a recovery agent.
Sometimes the other person is our CLIENT himself/herself (e.g. welcome, PTP or token calls).
Decide from the conversation who the other person is. Never call our executive an "agent" and
never call the creditor a "customer".`;

export const SUMMARY_FORMAT = `Write a SHORT, factual summary in English: key points only.
This summary is shared with OUR CLIENT, so write it as a clear update for them - no internal notes.
No overview, no introduction, no story - start directly with the first label below.

ONE short line per label, in this order. LEAVE OUT any label the call did not cover:
Spoke with: creditor / bank / app name, department and person's name (or "Client" if it was our client)
Client: our client's name and any loan / account / reference number mentioned
Loan details: loan type, outstanding, overdue, EMI, DPD / months unpaid
Amounts & dates: every amount and date said (settlement offer, PTP, token, payment, due dates)
Contacts: phone numbers, emails, branch or address given in the call
Discussion: what we asked or explained (settlement, stop harassment, NOC, closure, payment plan...)
Creditor response: what they agreed, refused or asked for

Do NOT add "Outcome" or "Next step" lines.
Rules: write numbers, amounts (Rs), dates and names EXACTLY as said. Don't guess - leave a label out
if it is unclear. No opinions about tone unless it matters (e.g. abusive / threatening).
For a very short call, "Spoke with" and one other line are enough.`;

export const TRANSCRIPT_LABELS = `Start each turn on a new line with "Executive:" (our side) and "Creditor:" for the
bank / app / recovery side - or "Client:" if the other person is our client. Use "Other:" only if it is really unclear.`;

// ===== Client calls (customer care: CC_SD, CC_SML) =====
export const CLIENT_ROLES = `Our company is a debt-settlement firm in India. This is a CUSTOMER-CARE call between
OUR EXECUTIVE and OUR CLIENT (a borrower who has signed up with us). There is NO creditor on this call -
never label anyone "Creditor", even when creditors, banks or recovery calls are talked about.
How to tell them apart: our EXECUTIVE works for our company and talks about offer / settlement letters,
updating our legal team, creditors, the client's file and payment plan. Our CLIENT is the borrower who
talks about his/her own loans, payments, funds and the recovery calls he/she is getting.
Use the executive's and the client's names from "Known from the dialer" (first names are enough), and
use the names' gender (e.g. Ashifunisha = woman, Mr. Prasad = man) to tell the voices apart.
Never call our executive an "agent" and never call the client a "customer".`;

export const CLIENT_SUMMARY_FORMAT = `Write a SHORT, factual summary in English: key points only.
No overview, no introduction, no story - start directly with the first label below.

ONE short line per label, in this order. LEAVE OUT any label the call did not cover:
Client: client's name and any loan / account / reference number mentioned
Executive: our executive's name
Purpose: why the call happened (welcome, courtesy / follow-up, client query, payment reminder, documents...)
Client's query: what the client asked or complained about
Information given: what our executive explained (program progress, settlement status, payment plan, documents...)
Loan details: creditors / banks and loans mentioned, outstanding, EMI
Amounts & dates: every amount and date said (payments, PTP, token, due dates)
Client's commitment: what the client agreed to do and when (pay, share documents, call back...)

Do NOT add "Outcome" or "Next step" lines.
Rules: write numbers, amounts (Rs), dates and names EXACTLY as said. Don't guess - leave a label out
if it is unclear. Mention tone only if it matters (e.g. client very upset, threatening to leave).
For a very short call, "Client" and one other line are enough.`;

export const CLIENT_TRANSCRIPT_LABELS = `Start each turn on a new line with the speaker's first name and role, using the names
from "Known from the dialer", e.g. "Ashifunisha (Executive):" and "Chinmaya (Client):".
If a name is not known, use "Executive:" / "Client:".`;

// Pick the right set for a call
export function promptParts(department) {
    return isClientCall(department)
        ? { roles: CLIENT_ROLES, format: CLIENT_SUMMARY_FORMAT, labels: CLIENT_TRANSCRIPT_LABELS, example: 'Client: ...\nPurpose: ...\nInformation given: ...' }
        : { roles: ROLES, format: SUMMARY_FORMAT, labels: TRANSCRIPT_LABELS, example: 'Spoke with: ...\nDiscussion: ...\nCreditor response: ...' };
}

function buildPrompt(department) {
    const { roles, format, example } = promptParts(department);
    return `You summarise recorded phone calls of a debt-settlement company in India.

${roles}

The transcript comes from speech-to-text: it is in Hinglish or Hindi, and some words may be misheard.

${format}

Return ONLY a JSON object: {"summary": "${example}"}`;
}
export async function summarise(transcript, context = {}) {
    const known = Object.entries(context).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');

    const res = await chatCompletion({
        temperature: 0.3,
        response_format: { type: 'json_object' },
        messages: [
            { role: 'system', content: buildPrompt(context.Department) },
            { role: 'user', content: `${known ? `Known from the dialer:\n${known}\n\n` : ''}Call transcript:\n\n${transcript}` },
        ],
    });

    // Expected: {"summary": "..."}. Some providers wrap it in ```json fences or return plain text.
    const content = String(res.data.choices?.[0]?.message?.content || '').trim();
    const cleaned = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    let summary;
    try {
        summary = JSON.parse(cleaned).summary;
    } catch {
        summary = cleaned; // not JSON -> use the text as the summary
    }
    if (typeof summary !== 'string' || !summary.trim()) throw new Error('AI returned no summary');
    return summary.trim();
}