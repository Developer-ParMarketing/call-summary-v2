'use client';

import { useEffect, useState } from 'react';
import StatusBadge from './StatusBadge';
import { apiFetch, AuthError } from '@/lib/api';
import { SKIP_TEXT, ZOHO, formatFull, formatLength } from '@/lib/format';

// Summary: "Overview:" as a short paragraph, then "Label: text" key points with bold labels
function SummaryLines({ text }) {
    const lines = String(text).split(/\n+/).map((l) => l.replace(/^[-*•]\s*/, '').trim()).filter(Boolean);
    const parsed = lines.map((line) => {
        const m = /^([^:]{2,24}):\s*(.*)$/.exec(line);
        return m ? { label: m[1], text: m[2] } : { label: '', text: line };
    });
    const overview = parsed.filter((p) => /^overview$/i.test(p.label));
    const points = parsed.filter((p) => !/^overview$/i.test(p.label));
    return (
        <>
            {overview.map((p, i) => <p key={i} className="overview">{p.text}</p>)}
            {points.length > 0 && (
                <ul className="points">
                    {points.map((p, i) => <li key={i}>{p.label ? <><b>{p.label}:</b> {p.text}</> : p.text}</li>)}
                </ul>
            )}
        </>
    );
}

function Fact({ label, children }) {
    if (!children) return null;
    return (<><dt>{label}</dt><dd>{children}</dd></>);
}

// Slide-in panel with everything about one call
export default function CallPanel({ callId, apiKey, onClose, onAuthError, onRetried }) {
    const [call, setCall] = useState(null);
    const [error, setError] = useState('');
    const [showHindi, setShowHindi] = useState(false); // Hinglish first, original Hindi on request
    const [retrying, setRetrying] = useState(false);
    const [sendingZoho, setSendingZoho] = useState(false);

    // Send this call's remark to Zoho again, then reload the call
    const resendZoho = async () => {
        setSendingZoho(true);
        try {
            const r = await apiFetch(`/api/process/zoho/${encodeURIComponent(callId)}`, apiKey, { method: 'POST' });
            onRetried?.(r.message);
            setCall(await apiFetch(`/api/dashboard/calls/${encodeURIComponent(callId)}`, apiKey));
        } catch (e) {
            if (e instanceof AuthError) onAuthError(e.message);
            else setError(`Could not send to Zoho: ${e.message}`);
        } finally {
            setSendingZoho(false);
        }
    };

    const retry = async () => {
        setRetrying(true);
        try {
            const r = await apiFetch(`/api/process/retry/${encodeURIComponent(callId)}`, apiKey, { method: 'POST' });
            onRetried?.(r.message);
            onClose();
        } catch (e) {
            if (e instanceof AuthError) onAuthError(e.message);
            else setError(`Could not retry: ${e.message}`);
        } finally {
            setRetrying(false);
        }
    };

    useEffect(() => {
        if (!callId) return;
        let cancelled = false;
        setCall(null);
        setError('');
        setShowHindi(false);
        apiFetch(`/api/dashboard/calls/${encodeURIComponent(callId)}`, apiKey)
            .then((c) => { if (!cancelled) setCall(c); })
            .catch((e) => {
                if (cancelled) return;
                if (e instanceof AuthError) onAuthError(e.message);
                else setError(`Could not load this call: ${e.message}`);
            });
        return () => { cancelled = true; };
    }, [callId, apiKey, onAuthError]);

    useEffect(() => {
        const onKey = (e) => e.key === 'Escape' && onClose();
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    const open = Boolean(callId);
    const problem = call?.status === 'skipped' ? (SKIP_TEXT[call.skipReason] || call.skipReason)
        : call?.status === 'failed' ? call.errorMessage : '';

    return (
        <>
            <div className={`scrim ${open ? 'open' : ''}`} onClick={onClose} />
            <aside className={`panel ${open ? 'open' : ''}`} aria-label="Call details" aria-hidden={!open}>
                <div className="panel-head">
                    <div>
                        <h2>{call ? (call.customerName || call.clientNameZoho || 'Unknown customer') : 'Loading…'}</h2>
                        {call && (
                            <div className="sub">
                                <StatusBadge status={call.status} /> &nbsp; {call.firstDisposition || 'No disposition'}
                            </div>
                        )}
                    </div>
                    <button className="btn x" onClick={onClose}>Close</button>
                </div>

                <div className="panel-body">
                    {error && <div className="problem">{error}</div>}

                    {call && (
                        <>
                            {problem && (
                                <div className="section problem">
                                    {problem}
                                    {call.status === 'failed' && (
                                        <div style={{ marginTop: 10 }}>
                                            <button className="btn primary" onClick={retry} disabled={retrying}>
                                                {retrying ? 'Retrying…' : 'Try again'}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            <dl className="facts">
                                <Fact label="Call ID">{call.callId}</Fact>
                                <Fact label="Phone">{call.phone}</Fact>
                                <Fact label="Email">{call.email}</Fact>
                                <Fact label="Agent">{call.agentName}</Fact>
                                <Fact label="Campaign">{call.campaign}</Fact>
                                <Fact label="Department">{call.department}</Fact>
                                <Fact label="Brand">{call.brand}</Fact>
                                <Fact label="Portal ID">{call.portalId || call.sdPortalId || call.smlPortalId}</Fact>
                                <Fact label="Client (Zoho)">{[call.clientNameZoho, call.clientNumberZoho].filter(Boolean).join(' · ')}</Fact>
                                <Fact label="Creditor bank">{call.creditorsBankName}</Fact>
                                <Fact label="Creditor landline">{call.creditorLandlineNumber}</Fact>
                                <Fact label="Sent to">
                                    {call.creatorStatus ? (
                                        <>
                                            Zoho Creator · Time_Line_New &nbsp;
                                            <span style={{ color: ZOHO[call.creatorStatus]?.color }}>{ZOHO[call.creatorStatus]?.label || call.creatorStatus}</span>
                                            {call.creatorRecordId && <div className="sub">Record ID {call.creatorRecordId}</div>}
                                            {call.creatorStatus === 'failed' && call.creatorError && <div className="sub">{call.creatorError}</div>}
                                            {call.creatorSyncedAt && <div className="sub">Last try {formatFull(call.creatorSyncedAt)} · {call.creatorAttempts || 0} {call.creatorAttempts === 1 ? 'try' : 'tries'}</div>}
                                        </>
                                    ) : call.zohoBrand ? (
                                        `Zoho CRM · ${call.zohoBrand === 'sml' ? 'SML_Portal' : 'SD_Portal'} (${call.portalId})`
                                    ) : /^\s*cc_s(d|ml)\s*$/i.test(call.department || '') ? (
                                        <span className="muted">Zoho Creator · Time_Line_New, after the summary is ready</span>
                                    ) : (
                                        <span className="muted">Not sent to Zoho (no SD / SML portal ID)</span>
                                    )}
                                </Fact>
                                <Fact label="Remark">{call.remark}</Fact>
                                <Fact label="Zoho remark">
                                    {call.zohoStatus && (
                                        <>
                                            <span style={{ color: ZOHO[call.zohoStatus]?.color }}>{ZOHO[call.zohoStatus]?.long || call.zohoStatus}</span>
                                            {call.zohoStatus === 'failed' && call.zohoError && <div className="sub">{call.zohoError}</div>}
                                            {call.zohoSyncedAt && <div className="sub">Last try {formatFull(call.zohoSyncedAt)} · {call.zohoAttempts || 0} {call.zohoAttempts === 1 ? 'try' : 'tries'}</div>}
                                        </>
                                    )}
                                </Fact>
                                <Fact label="Zoho AI summary">
                                    {call.zohoSummaryStatus && (
                                        <>
                                            <span style={{ color: ZOHO[call.zohoSummaryStatus]?.color }}>{ZOHO[call.zohoSummaryStatus]?.long || call.zohoSummaryStatus}</span>
                                            {call.zohoSummaryStatus === 'failed' && call.zohoSummaryError && <div className="sub">{call.zohoSummaryError}</div>}
                                            {call.zohoSummarySyncedAt && <div className="sub">Last try {formatFull(call.zohoSummarySyncedAt)} · {call.zohoSummaryAttempts || 0} {call.zohoSummaryAttempts === 1 ? 'try' : 'tries'}</div>}
                                        </>
                                    )}
                                </Fact>
                                {call.portalId && ((call.remark && call.zohoStatus !== 'updated') || (call.summary && call.zohoSummaryStatus && call.zohoSummaryStatus !== 'updated')) && (
                                    <><dt></dt><dd>
                                        <button className="btn" onClick={resendZoho} disabled={sendingZoho}>
                                            {sendingZoho ? 'Sending…' : 'Send to Zoho again'}
                                        </button>
                                    </dd></>
                                )}
                                <Fact label="Sub-disposition">{call.secondDisposition}</Fact>
                                <Fact label="Call started">{formatFull(call.callStartTime)}</Fact>
                                <Fact label="Call ended">{formatFull(call.callEndTime)}</Fact>
                                <Fact label="Length">{call.audioSeconds != null ? formatLength(call.audioSeconds) : ''}</Fact>
                                <Fact label="Received">{formatFull(call.createdAt)}</Fact>
                                <Fact label="Last update">{formatFull(call.updatedAt)}</Fact>
                                <Fact label="Recording">
                                    {call.recordUrl
                                        ? <a href={call.recordUrl} target="_blank" rel="noopener noreferrer">Open recording</a>
                                        : <span className="muted">Not sent by the dialer</span>}
                                </Fact>
                            </dl>

                            <div className="section">
                                <h3>Summary</h3>
                                {call.summary
                                    ? <SummaryLines text={call.summary} />
                                    : <div className="muted">
                                        {call.transcript
                                            ? 'Not written yet. It is created when this call is processed with AI summaries on.'
                                            : 'Not available. The call has no transcript yet.'}
                                    </div>}
                            </div>

                            <div className="section">
                                <h3>
                                    Transcript
                                    {call.transcriptSource === 'ai' && <span className="sub" style={{ fontWeight: 400, marginLeft: 8 }}>by AI from the recording</span>}
                                    {call.transcriptHinglish && call.transcript && call.transcriptHinglish !== call.transcript && (
                                        <span className="tabs" role="group" aria-label="Transcript language">
                                            <button aria-pressed={!showHindi} onClick={() => setShowHindi(false)}>Hinglish</button>
                                            <button aria-pressed={showHindi} onClick={() => setShowHindi(true)}>Original Hindi</button>
                                        </span>
                                    )}
                                </h3>
                                {!call.transcript && <div className="muted">Not transcribed.</div>}
                                {call.transcript && (call.transcriptHinglish && !showHindi
                                    ? <div className="text hi">{call.transcriptHinglish}</div>
                                    : <div className="text hi" lang="hi">{call.transcript}</div>)}
                                {call.transcript && !call.transcriptHinglish && (
                                    <div className="muted" style={{ marginTop: 8 }}>
                                        Hinglish version not created yet. It is added the next time this call is processed.
                                    </div>
                                )}
                            </div>

                            <details className="section">
                                <summary>Everything the dialer sent</summary>
                                <pre>{JSON.stringify(call.dialerData || {}, null, 2)}</pre>
                                {call.rawBody && (<><h3>Unreadable body (as received)</h3><pre>{call.rawBody}</pre></>)}
                            </details>
                        </>
                    )}
                </div>
            </aside>
        </>
    );
}