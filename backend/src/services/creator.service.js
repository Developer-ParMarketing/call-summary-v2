// CC_SD / CC_SML calls -> one new record in Zoho Creator form Time_Line_New (after the call is summarised).
// These departments do NOT get the old CRM portal update (Agent_Comments / AI_Summery / Status).
//   CC_SD  -> SD token  (api.singledebt.in/token)
//   CC_SML -> SML token (platform-api.settlemyloan.in/token)
import axios from 'axios';
import { getZohoToken, getSmlToken } from '../config/tokenService.js';
import { config } from '../config/index.js';
import { Call } from '../models/Call.js';

const TOKENS = { sd: getZohoToken, sml: getSmlToken };

// 'sd' | 'sml' when this department's calls go to Zoho Creator, else null
export function creatorBrandFor(department) {
    const c = config.creator;
    if (!c.enabled) return null;
    const d = String(department || '').trim().toUpperCase();
    if (!d) return null;
    if (c.sdDepartments.includes(d)) return 'sd';
    if (c.smlDepartments.includes(d)) return 'sml';
    return null;
}

// Zoho Creator date format: 29-Dec-2026 (India time)
function creatorDate(date) {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    }).formatToParts(date);
    const get = (type) => parts.find((p) => p.type === type)?.value;
    return `${get('day')}-${get('month')}-${get('year')}`;
}

// The record we send for one call
export function timelineBody(call) {
    const footer = config.zoho.summaryFooter;
    const summary = String(call.summary || '').trim();
    return {
        data: {
            Customer_Email: call.email || '',
            Query_Type: config.creator.queryType,
            AI_Summery: footer ? `${summary}\n\n${footer}` : summary,
            Status: call.firstDisposition || '',
            Date_field: creatorDate(call.callStartTime || call.createdAt || new Date()),
        },
    };
}

async function postRecord(brand, body) {
    const url = brand === 'sml' ? config.creator.smlUrl : config.creator.sdUrl;
    const send = async (token) => axios.post(url, body, {
        headers: { Authorization: `Zoho-oauthtoken ${token}`, 'Content-Type': 'application/json' },
        timeout: 20000,
    });
    try {
        return await send(await TOKENS[brand]());
    } catch (err) {
        if (err.response?.status === 401) return send(await TOKENS[brand](true)); // expired token: fresh one, once
        throw err;
    }
}

// Create the Time_Line_New record for one call and save the result on the call
export async function syncTimeline(callId) {
    const call = await Call.findOne({ callId });
    const brand = creatorBrandFor(call?.department);
    if (!call?.summary || !brand) return;
    if (call.creatorStatus === 'updated') return; // record already created - never create it twice

    let status;
    let error;
    let recordId;
    try {
        const res = await postRecord(brand, timelineBody(call));
        const r = Array.isArray(res.data?.data) ? res.data.data[0] : res.data;
        const code = r?.code ?? res.data?.code;
        recordId = r?.data?.ID || res.data?.data?.ID;
        if (code === 3000) status = 'updated';
        else { status = 'failed'; error = JSON.stringify(res.data).slice(0, 500); }
    } catch (err) {
        const detail = err.response?.data ? JSON.stringify(err.response.data) : '';
        status = 'failed';
        error = `${err.message}${detail ? ` - ${detail}` : ''}`.slice(0, 500);
    }

    call.creatorStatus = status;
    call.creatorRecordId = recordId || call.creatorRecordId;
    call.creatorError = error;
    call.creatorAttempts = (call.creatorAttempts || 0) + 1;
    call.creatorSyncedAt = new Date();
    await call.save();
    console.log(`[creator] timeline ${callId} ${brand} ${call.department}: ${status}${error ? ` (${error})` : ''}`);
}

// Called by the worker right after a CC call gets its summary. Never fails the call.
export async function sendTimelineLater(call) {
    if (!creatorBrandFor(call.department) || !call.summary) return;
    try {
        await Call.updateOne({ callId: call.callId, creatorStatus: { $ne: 'updated' } },
            { $set: { creatorStatus: 'pending', creatorAttempts: 0 } });
        await syncTimeline(call.callId);
    } catch (err) {
        console.error(`[creator] timeline ${call.callId}:`, err.message);
    }
}

// Every minute: send pending records, retry failed ones every ZOHO_RETRY_MINUTES, up to ZOHO_MAX_ATTEMPTS
export function startCreatorAutoRetry() {
    const { enabled, sdDepartments, smlDepartments } = config.creator;
    console.log(`[creator] CC calls -> Time_Line_New: ${enabled ? `ON (SD token: ${sdDepartments.join(', ')} | SML token: ${smlDepartments.join(', ')})` : 'OFF'}`);
    if (!enabled) return;
    const { retryMinutes, maxAttempts } = config.zoho;

    let running = false;
    const tick = async () => {
        if (running) return;
        running = true;
        try {
            const due = await Call.find({
                creatorAttempts: { $lt: maxAttempts },
                $or: [
                    { creatorStatus: 'pending' },
                    { creatorStatus: 'failed', creatorSyncedAt: { $lt: new Date(Date.now() - retryMinutes * 60 * 1000) } },
                ],
            }, { callId: 1 }).sort({ updatedAt: 1 }).limit(100).lean();
            for (const c of due) await syncTimeline(c.callId);
        } catch (err) {
            console.error('[creator] auto-retry error:', err.message);
        } finally {
            running = false;
        }
    };
    setTimeout(tick, 15 * 1000);
    setInterval(tick, 60 * 1000);
}