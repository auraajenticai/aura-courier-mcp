/**
 * Offline Bangladesh gazetteer:
 *  - detectThanaFromText: the thana a customer actually wrote in the address
 *  - toEnglishAdminName: Bangla district/division names (Google sometimes returns them even with language=en)
 *
 * Thana coverage is Dhaka + Chattogram metro and the nearby suburbs. An address outside this
 * list is left to the geocoder, as before.
 */
export interface ThanaMatch {
    thana: string;
    district: string;
}
/**
 * Thana written in the address text, or null. A thana name beats a neighbourhood name; among
 * equals the later one wins, as Bangladeshi addresses run from specific to general.
 */
export declare function detectThanaFromText(address: string, districtHint?: string): ThanaMatch | null;
/** "ঢাকা জেলা" -> "Dhaka District", "ঢাকা বিভাগ" -> "Dhaka Division". Anything else is returned unchanged. */
export declare function toEnglishAdminName(name: string, level: "district" | "division" | "thana"): string;
