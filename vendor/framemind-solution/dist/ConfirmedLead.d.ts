/** Browser-safe contract. SMTP, database credentials and recipient routing stay on the server. */
export interface ConfirmedLead {
    requestId: string;
    confirmed: true;
    name: string;
    email: string;
    message: string;
}
export declare function validateConfirmedLead(value: unknown): ConfirmedLead | null;
//# sourceMappingURL=ConfirmedLead.d.ts.map