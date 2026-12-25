export type WritableField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
export declare function canWriteField(el: WritableField): boolean;
/**
 * Převede hodnotu od návštěvníka na tvar, který pole přijme (výběr podle popisku,
 * české datum, desetinná čárka). null = hodnota do pole nepatří nebo není jednoznačná.
 */
export declare function normalizeFieldValue(el: WritableField, value: string): string | null;
/**
 * true = GhostPilot na prvek sám kliknout nesmí (odeslání, souhlas, platba, mazání,
 * přihlášení, telefonát, stažení…). Highlight a scroll na něj dál fungují.
 */
export declare function isUnsafeAutonomousClick(el: any): boolean;
//# sourceMappingURL=ClickSafety.d.ts.map