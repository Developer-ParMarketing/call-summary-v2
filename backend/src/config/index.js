// All settings in one place, read from .env (loaded by index.js / worker.js before this file).

const list = (text, fallback) =>
    String(text || fallback)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

export const config = {
    port: Number(process.env.PORT) || 8030,
    ingestApiKey: process.env.INGEST_API_KEY,
    mongoUri: process.env.MONGODB_URI,

    // PBX has an incomplete SSL chain -> false skips the check for recording downloads only
    recordingTlsVerify: process.env.RECORDING_TLS_VERIFY !== 'false',

    bhashini: {
        userId: process.env.BHASHINI_USER_ID,
        udyatKey: process.env.BHASHINI_UDYAT_KEY,
        pipelineId: process.env.BHASHINI_PIPELINE_ID || '64392f96daac500b55c543cd',
    },

    // AI provider for summaries (any OpenAI-compatible API: OpenAI, Gemini, Groq, Ollama...)
    ai: {
        baseUrl: (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
        apiKey: process.env.AI_API_KEY || process.env.OPENAI_API_KEY,
        model: process.env.AI_MODEL || process.env.OPENAI_MODEL || 'gpt-4o-mini',
        minGapMs: Number(process.env.AI_MIN_GAP_MS) || 0, // wait between requests (free tiers allow few per minute)
        fallbackModel: process.env.AI_FALLBACK_MODEL || '', // used when the main model is overloaded (503)
    },

    // false = transcribe only (no OpenAI calls at all). Calls stay 'transcribed' until switched on.
    aiEnabled: process.env.SUMMARY_ENABLED !== 'false',
    // false = keep only the Hindi transcript (no Hinglish conversion)
    hinglishEnabled: process.env.HINGLISH_ENABLED !== 'false',
    // 'bhashini' = free, right after transcription (default) | 'openai' = better English words, needs credits
    hinglishSource: process.env.HINGLISH_SOURCE === 'openai' ? 'openai' : 'bhashini',

    // How calls are transcribed:
    //   'ai'       = the AI listens to the recording (Hinglish transcript + summary in ONE request) - best
    //   'bhashini' = Bhashini speech-to-text, then Hinglish + summary as separate steps
    transcribeEngine: process.env.TRANSCRIBE_ENGINE === 'bhashini' ? 'bhashini' : 'ai',

    // Only calls with these dispositions are transcribed / summarised (case doesn't matter)
    dispositions: list(process.env.PROCESS_DISPOSITIONS, 'Explain DMP,Explained DMP'),
    // ...and every call from these campaigns, whatever the disposition (empty = none)
    campaigns: list(process.env.PROCESS_CAMPAIGNS, ' '),
    // ...and every call from these departments, whatever the disposition (e.g. CC_SD,CC_SML)
    departments: list(process.env.PROCESS_DEPARTMENTS, ' '),
    // Departments whose calls are executive <-> our client (no creditor): client-call summary format
    clientCallDepartments: list(process.env.CLIENT_CALL_DEPARTMENTS, 'CC_SD,CC_SML'),
    // Night window for automatic processing (India time). Empty = manual only.
    window: {
        start: process.env.PROCESS_WINDOW_START,
        end: process.env.PROCESS_WINDOW_END,
        timezone: process.env.PROCESS_TIMEZONE || 'Asia/Kolkata',
    },

    minCallSeconds: Number(process.env.MIN_CALL_SECONDS) || 30,

    // Real-time: process calls all day as they arrive (the night window still runs and retries failed calls)
    realtime: process.env.PROCESS_REALTIME === 'true',
    // Real-time waits this long after a call arrives, so the PBX has finished saving the recording
    realtimeDelayMinutes: Number(process.env.PROCESS_DELAY_MINUTES ?? 2),

    // CC_SD / CC_SML calls -> new record in Zoho Creator form Time_Line_New (instead of the CRM portal update)
    creator: {
        enabled: process.env.CREATOR_TIMELINE_ENABLED === 'true',
        sdDepartments: list(process.env.CREATOR_SD_DEPARTMENTS, 'CC_SD').map((d) => d.toUpperCase()),   // SD token
        smlDepartments: list(process.env.CREATOR_SML_DEPARTMENTS, 'CC_SML').map((d) => d.toUpperCase()), // SML token
        sdUrl: process.env.CREATOR_SD_URL || 'https://www.zohoapis.in/creator/v2.1/data/singledebt100/debt-management/form/Time_Line_New',
        smlUrl: process.env.CREATOR_SML_URL || 'https://www.zohoapis.in/creator/v2.1/data/singledebt100/debt-management/form/Time_Line_New',
        queryType: process.env.CREATOR_QUERY_TYPE || 'General Queries',
    },

    // Dialer Remark -> Zoho portal Agent_Comments (SD / SML), same as lead-upload
    zoho: {
        enabled: process.env.ZOHO_REMARK_ENABLED === 'true',
        retryMinutes: Number(process.env.ZOHO_RETRY_MINUTES) || 5,
        maxAttempts: Number(process.env.ZOHO_MAX_ATTEMPTS) || 12, // 12 x 5 min = keep trying for 1 hour
        // AI summary -> this Zoho field on the same portal record (after the call is summarised)
        summaryEnabled: process.env.ZOHO_SUMMARY_ENABLED === 'true',
        summaryField: process.env.ZOHO_SUMMARY_FIELD || 'AI_Summery',
        // Added as the last line of every AI summary sent to Zoho (set ZOHO_SUMMARY_FOOTER= to remove it)
        summaryFooter: (process.env.ZOHO_SUMMARY_FOOTER ?? 'This summary has been generated using AI and is intended for informational purposes only. Please verify for accuracy.').trim(),
        // With the remark, also set Status = Completed on the portal record (only for these brands)
        statusField: process.env.ZOHO_STATUS_FIELD ?? 'Status',
        statusValue: process.env.ZOHO_STATUS_VALUE || 'Completed',
        statusBrands: list(process.env.ZOHO_STATUS_BRANDS, 'sd').map((b) => b.toLowerCase()),
    },
};