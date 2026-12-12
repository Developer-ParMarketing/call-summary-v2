import mongoose from 'mongoose';

// completed = remark added to Zoho and nothing to summarise (no recording / disposition not selected)
export const STATUSES = ['queued', 'processing', 'transcribed', 'done', 'completed', 'failed', 'skipped'];

const callSchema = new mongoose.Schema(
    {
        callId: { type: String, required: true, unique: true },
        callIdSource: String, // 'dialer' | 'record_url' | 'generated'
        firstDisposition: String,
        secondDisposition: String,
        recordUrl: String,

        // Main details from the dialer (for search / dashboard)
        customerName: String,
        phone: String,
        email: String,
        agentName: String,
        agentUsername: String,
        agentId: String,
        campaign: String,
        campaignId: String,
        brand: String,
        callType: String,
        source: String,
        extensionNo: String,
        zohoRefId: String,
        callStartTime: Date,
        callEndTime: Date,

        dialerData: Object, // everything the dialer sent, cleaned
        rawBody: String,    // the body as text, only if it was not valid JSON

        status: { type: String, enum: STATUSES, default: 'queued' },
        skipReason: String,   // why a call was skipped
        errorMessage: String, // why a call failed
        audioBytes: Number,
        audioSeconds: Number,
        language: String,
        transcript: String,         // Bhashini output (Devanagari Hindi)
        transcriptHinglish: String, // same text in Hinglish (Roman Hindi + English words)
        transcriptSource: String,   // 'ai' (AI listened to the audio) | 'bhashini'
        summary: String,            // English summary from OpenAI

        // Dialer Remark -> Zoho (SD_Portal / SML_Portal, field Agent_Comments)
        remark: String,             // dialer "Remark" (or "Remarks")
        sdPortalId: String,         // dialer "SD_Portal_ID", e.g. Cus_No_328357
        smlPortalId: String,        // dialer "SML_Portal_ID"
        portalId: String,
        clientNameZoho: String,     // client name as in Zoho
        clientNumberZoho: String,   // client number as in Zoho
        creditorsBankName: String,
        creditorLandlineNumber: String,         // the one used for Zoho (SD or SML)
        department: String,         // dialer "department" - decides which Zoho actions run
        zohoBrand: String,          // 'sd' | 'sml'
        zohoStatus: String,         // 'pending' | 'updated' | 'not_found' | 'failed'
        zohoRecordId: String,
        zohoError: String,
        zohoAttempts: Number,
        zohoSyncedAt: Date,
        // AI summary -> Zoho field AI_Summery (same portal record)
        zohoSummaryStatus: String,  // 'pending' | 'updated' | 'not_found' | 'failed'
        zohoSummaryError: String,
        zohoSummaryAttempts: Number,
        zohoSummarySyncedAt: Date,
        // CC_SD / CC_SML: AI summary -> new record in Zoho Creator Time_Line_New
        creatorStatus: String,      // 'pending' | 'updated' | 'failed'
        creatorRecordId: String,
        creatorError: String,
        creatorAttempts: Number,
        creatorSyncedAt: Date,
    },
    { timestamps: true }
);

// Indexes so the worker queue and the dashboard stay fast as data grows
callSchema.index({ status: 1, createdAt: 1 });            // worker: oldest queued call
callSchema.index({ createdAt: -1 });                       // dashboard: newest first
callSchema.index({ firstDisposition: 1, createdAt: -1 });  // dashboard: disposition filter
callSchema.index({ firstDisposition: 1, status: 1 });      // stats: counts per status
callSchema.index({ zohoStatus: 1, updatedAt: 1 });          // Zoho remark auto-retry
callSchema.index({ zohoSummaryStatus: 1, updatedAt: 1 });   // Zoho summary auto-retry
callSchema.index({ creatorStatus: 1, updatedAt: 1 });       // Zoho Creator timeline auto-retry

export const Call = mongoose.model('Call', callSchema);