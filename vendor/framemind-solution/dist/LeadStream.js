import { SafetyShield } from './SafetyShield.js';
export class InMemoryLeadDispatcher {
    constructor() {
        this.id = 'in-memory-lead-dispatcher';
        this.dispatched = [];
    }
    async dispatch(lead) {
        this.dispatched.push(lead);
        return {
            success: true,
            leadId: lead.leadId,
            recipient: 'in-memory-queue',
        };
    }
}
export class LeadStream {
    constructor(domain, dispatcher, learningSink) {
        this.domain = domain;
        this.dispatcher = dispatcher;
        this.learningSink = learningSink;
    }
    /**
     * Transforms an extracted lead into a structured LeadRecord with full details
     * for authorized delivery (Stream 1).
     */
    createRecord(extracted, metadata) {
        const leadId = 'lead_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
        return {
            leadId,
            timestamp: new Date(),
            domain: this.domain,
            type: extracted.type || 'general',
            contact: {
                name: extracted.name,
                phone: extracted.phone,
                email: extracted.email,
            },
            details: {
                childYear: extracted.childYear,
                service: extracted.service,
                notes: extracted.notes,
                ...(metadata || {}),
            },
        };
    }
    /**
     * Transforms a LeadRecord into a 100% PII-free LearningEvent (Stream 2).
     * Strips all personal names, phone numbers, and emails.
     */
    static toSafeLearningEvent(lead) {
        return {
            kind: 'conversion',
            payload: {
                domain: lead.domain,
                type: lead.type,
                childYear: lead.details.childYear,
                service: lead.details.service,
                hasPhone: !!lead.contact.phone,
                hasEmail: !!lead.contact.email,
                timestamp: lead.timestamp.toISOString(),
            },
        };
    }
    /**
     * Dual-stream processing:
     * 1. Stream 1: Delivers full contact info directly to club/business owner.
     * 2. Stream 2: Emits anonymized conversion metrics to learning sink (Zero PII).
     */
    async processInput(text, contextHint) {
        const extracted = SafetyShield.extractLead(text, contextHint);
        if (!extracted.validLead) {
            return { handled: false };
        }
        const record = this.createRecord(extracted);
        // Stream 1: Dispatch to authorized recipient
        const result = await this.dispatcher.dispatch(record);
        if (!result.success)
            return { handled: false };
        // Stream 2: Anonymized learning signal
        if (this.learningSink) {
            const safeEvent = LeadStream.toSafeLearningEvent(record);
            await this.learningSink.record(safeEvent);
        }
        return { handled: true, lead: record };
    }
}
//# sourceMappingURL=LeadStream.js.map