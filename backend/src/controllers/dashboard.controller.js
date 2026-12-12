import { Call, STATUSES } from '../models/Call.js';
import { selectedCallQuery, selectedDispositions } from '../services/dispositions.js';

export const ZOHO_STATUSES = ['pending', 'updated', 'not_found', 'failed'];

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

// Filters shared by the table and the counts:
//   dmpOnly=true      only the calls we process (PROCESS_DISPOSITIONS or PROCESS_CAMPAIGNS)
//   from / to         India days, e.g. 2026-10-13
//   disposition, search, status + zoho (table only)
//   brand             one brand (as the dialer sends it; case / spaces ignored), "__none__" = no brand
function buildFilter(q, { withStatus = true, withBrand = true } = {}) {
    const and = [];

    if (q.dmpOnly === 'true') and.push(selectedCallQuery());
    if (withBrand && q.brand === '__none__') and.push({ brand: { $in: [null, ''] } });
    else if (withBrand && q.brand) {
        const words = String(q.brand).trim().split(/\s+/).map(escapeRegex).join('\\s*');
        and.push({ brand: new RegExp(`^\\s*${words}\\s*$`, 'i') });
    }

    // department: "__cc__" = every CC department (CC_SD, CC_SML, ...), "__none__" = no department, else one department
    if (q.department === '__cc__') and.push({ department: /^\s*cc_/i });
    else if (q.department === '__none__') and.push({ department: { $in: [null, ''] } });
    else if (q.department) and.push({ department: new RegExp(`^\\s*${escapeRegex(String(q.department).trim())}\\s*$`, 'i') });
    if (q.disposition) {
        // case / extra spaces don't matter ("creditor call" = "Creditor Call")
        const words = String(q.disposition).trim().split(/\s+/).map(escapeRegex).join('\\s+');
        and.push({ firstDisposition: new RegExp(`^\\s*${words}\\s*$`, 'i') });
    }
    if (withStatus && STATUSES.includes(q.status)) and.push({ status: q.status });
    if (withStatus && ZOHO_STATUSES.includes(q.zoho)) and.push({ zohoStatus: q.zoho });
    if (withStatus && q.zoho === 'any') and.push({ zohoStatus: { $in: ZOHO_STATUSES } });

    const search = String(q.search || '').trim();
    if (search) {
        const rx = new RegExp(escapeRegex(search.slice(0, 100)), 'i');
        and.push({
            $or: [
                { callId: rx }, { customerName: rx }, { phone: rx }, { agentName: rx }, { campaign: rx },
                { portalId: rx }, { clientNameZoho: rx }, { clientNumberZoho: rx },
            ]
        });
    }

    if (isDay(q.from) || isDay(q.to)) {
        const range = {};
        if (isDay(q.from)) range.$gte = new Date(`${q.from}T00:00:00+05:30`);
        if (isDay(q.to)) range.$lt = new Date(new Date(`${q.to}T00:00:00+05:30`).getTime() + 86400000);
        and.push({ createdAt: range });
    }

    return and.length ? { $and: and } : {};
}

// GET /api/dashboard/calls  -> one page of calls, light fields only (no transcripts)
export async function listCalls(req, res) {
    const filter = buildFilter(req.query);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const hasText = (field) => ({ $gt: [{ $strLenCP: { $ifNull: [field, ''] } }, 0] });

    const [items, total] = await Promise.all([
        Call.aggregate([
            { $match: filter },
            { $sort: { createdAt: -1 } },
            { $skip: (page - 1) * limit },
            { $limit: limit },
            {
                $project: {
                    _id: 0, callId: 1, status: 1, skipReason: 1, errorMessage: 1,
                    customerName: 1, clientNameZoho: 1, phone: 1, agentName: 1, campaign: 1,
                    firstDisposition: 1, audioSeconds: 1, callStartTime: 1, callEndTime: 1, createdAt: 1,
                    zohoStatus: 1, zohoError: 1, zohoBrand: 1, creatorStatus: 1, creatorError: 1,
                    hasTranscript: hasText('$transcript'),
                    hasSummary: hasText('$summary'),
                    summaryPreview: { $substrCP: [{ $ifNull: ['$summary', ''] }, 0, 160] }, // first words, for the Note column
                },
            },
        ]),
        Call.countDocuments(filter),
    ]);

    res.json({ items, total, page, pages: Math.max(Math.ceil(total / limit), 1) });
}

// GET /api/dashboard/stats  -> counts per status for the colour bar (same filters, minus status)
//                           + zohoCounts: remarks sent to Zoho, per result
// GET /api/dashboard/stats  -> counts per status for the colour bar (same filters, minus status)
//                           + zohoCounts: remarks sent to Zoho, per result
//                           + brands: calls per brand (same filters, minus brand) for the brand tabs
export async function stats(req, res) {
    const match = buildFilter(req.query, { withStatus: false });
    const matchAllBrands = buildFilter(req.query, { withStatus: false, withBrand: false });
    const [rows, zohoRows, brandRows] = await Promise.all([
        Call.aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
        Call.aggregate([
            { $match: { $and: [match, { zohoStatus: { $in: ZOHO_STATUSES } }] } },
            { $group: { _id: '$zohoStatus', count: { $sum: 1 } } },
        ]),
        // "SingleDebt", "SIngleDebt " and "singledebt" count as one brand
        Call.aggregate([
            { $match: matchAllBrands },
            {
                $group: {
                    _id: { $toLower: { $trim: { input: { $ifNull: ['$brand', ''] } } } },
                    name: { $first: { $trim: { input: { $ifNull: ['$brand', ''] } } } },
                    count: { $sum: 1 },
                }
            },
            { $sort: { count: -1 } },
        ]),
    ]);
    res.json({
        counts: Object.fromEntries(rows.map((r) => [r._id, r.count])),
        zohoCounts: Object.fromEntries(zohoRows.map((r) => [r._id, r.count])),
        brands: brandRows.map((r) => ({ value: r._id ? r.name : '__none__', name: r._id ? r.name : 'No brand', count: r.count })),
    });
}
// GET /api/dashboard/calls/:callId  -> everything about one call
export async function getCall(req, res) {
    const call = await Call.findOne({ callId: req.params.callId }, { _id: 0, __v: 0 }).lean();
    if (!call) return res.status(404).json({ error: 'Call not found' });
    res.json(call);
}

// GET /api/dashboard/filters  -> values for the disposition dropdown
//   selected:    the PROCESS_DISPOSITIONS list (summarised)
//   dispositions: every disposition the dialer has actually sent
export async function filters(req, res) {
    const [dispositions, departments] = await Promise.all([
        Call.distinct('firstDisposition'),
        Call.distinct('department'),
    ]);
    res.json({
        dispositions: dispositions.filter(Boolean).sort(),
        departments: [...new Set(departments.filter(Boolean).map((d) => d.trim().toUpperCase()))].sort(),
        selected: selectedDispositions,
    });
}