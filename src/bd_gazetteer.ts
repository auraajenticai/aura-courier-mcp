/**
 * Offline Bangladesh gazetteer:
 *  - detectThanaFromText: the thana a customer actually wrote in the address
 *  - toEnglishAdminName: Bangla district/division names (Google sometimes returns them even with language=en)
 *
 * Thana coverage is Dhaka + Chattogram metro and the nearby suburbs. An address outside this
 * list is left to the geocoder, as before.
 */

/** [English district, Bangla spellings and alternate English spellings] */
const DISTRICTS: Array<[string, ...string[]]> = [
  ["Bagerhat", "বাগেরহাট"], ["Bandarban", "বান্দরবান"], ["Barguna", "বরগুনা"],
  ["Barishal", "বরিশাল", "Barisal"], ["Bhola", "ভোলা"], ["Bogura", "বগুড়া", "Bogra"],
  ["Brahmanbaria", "ব্রাহ্মণবাড়িয়া"], ["Chandpur", "চাঁদপুর"], ["Chapai Nawabganj", "চাঁপাইনবাবগঞ্জ", "Chapainawabganj"],
  ["Chattogram", "চট্টগ্রাম", "Chittagong"], ["Chuadanga", "চুয়াডাঙ্গা"], ["Cox's Bazar", "কক্সবাজার", "Coxs Bazar", "Cox Bazar"],
  ["Cumilla", "কুমিল্লা", "Comilla"], ["Dhaka", "ঢাকা"], ["Dinajpur", "দিনাজপুর"],
  ["Faridpur", "ফরিদপুর"], ["Feni", "ফেনী"], ["Gaibandha", "গাইবান্ধা"],
  ["Gazipur", "গাজীপুর"], ["Gopalganj", "গোপালগঞ্জ"], ["Habiganj", "হবিগঞ্জ"],
  ["Jamalpur", "জামালপুর"], ["Jashore", "যশোর", "Jessore"], ["Jhalokati", "ঝালকাঠি", "Jhalakathi"],
  ["Jhenaidah", "ঝিনাইদহ"], ["Joypurhat", "জয়পুরহাট"], ["Khagrachhari", "খাগড়াছড়ি", "Khagrachari"],
  ["Khulna", "খুলনা"], ["Kishoreganj", "কিশোরগঞ্জ"], ["Kurigram", "কুড়িগ্রাম"],
  ["Kushtia", "কুষ্টিয়া"], ["Lakshmipur", "লক্ষ্মীপুর", "Laxmipur"], ["Lalmonirhat", "লালমনিরহাট"],
  ["Madaripur", "মাদারীপুর"], ["Magura", "মাগুরা"], ["Manikganj", "মানিকগঞ্জ"],
  ["Meherpur", "মেহেরপুর"], ["Moulvibazar", "মৌলভীবাজার", "Maulvibazar"], ["Munshiganj", "মুন্সিগঞ্জ", "মুন্সীগঞ্জ"],
  ["Mymensingh", "ময়মনসিংহ"], ["Naogaon", "নওগাঁ"], ["Narail", "নড়াইল"],
  ["Narayanganj", "নারায়ণগঞ্জ"], ["Narsingdi", "নরসিংদী"], ["Natore", "নাটোর"],
  ["Netrokona", "নেত্রকোণা", "নেত্রকোনা"], ["Nilphamari", "নীলফামারী"], ["Noakhali", "নোয়াখালী"],
  ["Pabna", "পাবনা"], ["Panchagarh", "পঞ্চগড়"], ["Patuakhali", "পটুয়াখালী"],
  ["Pirojpur", "পিরোজপুর"], ["Rajbari", "রাজবাড়ী"], ["Rajshahi", "রাজশাহী"],
  ["Rangamati", "রাঙ্গামাটি", "রাঙামাটি"], ["Rangpur", "রংপুর"], ["Satkhira", "সাতক্ষীরা"],
  ["Shariatpur", "শরীয়তপুর"], ["Sherpur", "শেরপুর"], ["Sirajganj", "সিরাজগঞ্জ"],
  ["Sunamganj", "সুনামগঞ্জ"], ["Sylhet", "সিলেট"], ["Tangail", "টাঙ্গাইল"],
  ["Thakurgaon", "ঠাকুরগাঁও"],
];

const DIVISIONS: Array<[string, ...string[]]> = [
  ["Barishal", "বরিশাল"], ["Chattogram", "চট্টগ্রাম"], ["Dhaka", "ঢাকা"], ["Khulna", "খুলনা"],
  ["Mymensingh", "ময়মনসিংহ"], ["Rajshahi", "রাজশাহী"], ["Rangpur", "রংপুর"], ["Sylhet", "সিলেট"],
];

interface ThanaEntry {
  thana: string;
  district: string;
  /** Names of the thana itself (English and Bangla) */
  names: string[];
  /** Neighbourhoods inside the thana; used only when no thana name is written */
  areas?: string[];
  /** The name also exists in other districts: require the district to be written */
  needsDistrict?: boolean;
}

const t = (thana: string, district: string, names: string[], areas?: string[], needsDistrict?: boolean): ThanaEntry => ({
  thana,
  district,
  names: [thana, ...names],
  areas,
  needsDistrict,
});

const THANAS: ThanaEntry[] = [
  // Dhaka metro
  t("Adabor", "Dhaka", ["আদাবর"]),
  t("Badda", "Dhaka", ["বাড্ডা"], ["aftabnagar", "আফতাবনগর"]),
  t("Banani", "Dhaka", ["বনানী"]),
  t("Bangshal", "Dhaka", ["বংশাল"]),
  t("Bimanbandar", "Dhaka", ["বিমানবন্দর"]),
  t("Cantonment", "Dhaka", ["ক্যান্টনমেন্ট"], undefined, true),
  t("Chawkbazar", "Dhaka", ["Chowkbazar", "চকবাজার"], undefined, true),
  t("Dakshinkhan", "Dhaka", ["দক্ষিণখান"]),
  t("Darus Salam", "Dhaka", ["Darussalam", "দারুস সালাম"]),
  t("Demra", "Dhaka", ["ডেমরা"]),
  t("Dhanmondi", "Dhaka", ["Dhanmandi", "ধানমন্ডি", "ধানমণ্ডি"]),
  t("Gendaria", "Dhaka", ["গেন্ডারিয়া"]),
  t("Gulshan", "Dhaka", ["গুলশান"], ["baridhara", "niketan", "বারিধারা"]),
  t("Hazaribagh", "Dhaka", ["Hazaribag", "হাজারীবাগ"]),
  t("Jatrabari", "Dhaka", ["যাত্রাবাড়ী"]),
  t("Kadamtali", "Dhaka", ["কদমতলী"], undefined, true),
  t("Kafrul", "Dhaka", ["কাফরুল"], ["kazipara", "কাজীপাড়া"]),
  t("Kalabagan", "Dhaka", ["কলাবাগান"]),
  t("Kamrangirchar", "Dhaka", ["কামরাঙ্গীরচর"]),
  t("Khilgaon", "Dhaka", ["খিলগাঁও"]),
  t("Khilkhet", "Dhaka", ["খিলক্ষেত"], ["nikunja", "নিকুঞ্জ"]),
  t("Kotwali", "Dhaka", ["কোতোয়ালী"], undefined, true),
  t("Lalbagh", "Dhaka", ["লালবাগ"], ["azimpur", "আজিমপুর"]),
  t("Mirpur", "Dhaka", ["মিরপুর"]),
  t("Mohammadpur", "Dhaka", ["Mohammedpur", "Muhammadpur", "মোহাম্মদপুর"], [
    "bosila", "bashila", "বসিলা", "lalmatia", "লালমাটিয়া", "shyamoli", "শ্যামলী",
  ]),
  t("Motijheel", "Dhaka", ["মতিঝিল"]),
  t("Mugda", "Dhaka", ["মুগদা"]),
  t("New Market", "Dhaka", ["নিউমার্কেট"], undefined, true),
  t("Pallabi", "Dhaka", ["পল্লবী"]),
  t("Paltan", "Dhaka", ["পল্টন"]),
  t("Ramna", "Dhaka", ["রমনা"], ["mogbazar", "moghbazar", "মগবাজার"]),
  t("Rampura", "Dhaka", ["রামপুরা"], ["banasree", "বনশ্রী"]),
  t("Rupnagar", "Dhaka", ["রূপনগর"]),
  t("Sabujbagh", "Dhaka", ["সবুজবাগ"], ["basabo", "বাসাবো"]),
  t("Shah Ali", "Dhaka", ["শাহ আলী"]),
  t("Shahbagh", "Dhaka", ["Shahbag", "শাহবাগ"]),
  t("Shahjahanpur", "Dhaka", ["শাহজাহানপুর"]),
  t("Sher-e-Bangla Nagar", "Dhaka", ["Sher e Bangla Nagar", "শেরেবাংলা নগর"], ["agargaon", "আগারগাঁও"]),
  t("Shyampur", "Dhaka", ["শ্যামপুর"], undefined, true),
  t("Sutrapur", "Dhaka", ["সূত্রাপুর"]),
  t("Tejgaon", "Dhaka", ["তেজগাঁও"], ["farmgate", "ফার্মগেট"]),
  t("Turag", "Dhaka", ["তুরাগ"]),
  t("Uttara", "Dhaka", ["উত্তরা"]),
  t("Uttarkhan", "Dhaka", ["উত্তরখান"]),
  t("Vatara", "Dhaka", ["Bhatara", "ভাটারা"], ["bashundhara r/a", "বসুন্ধরা আবাসিক"]),
  t("Wari", "Dhaka", ["ওয়ারী"]),
  // Dhaka district upazilas and suburbs
  t("Savar", "Dhaka", ["সাভার"]),
  t("Ashulia", "Dhaka", ["আশুলিয়া"]),
  t("Keraniganj", "Dhaka", ["কেরানীগঞ্জ"], ["ati bazar", "atibazar"]),
  t("Dhamrai", "Dhaka", ["ধামরাই"]),
  t("Tongi", "Gazipur", ["টঙ্গী"]),
  // Chattogram metro
  t("Akbar Shah", "Chattogram", ["Akbarshah", "আকবর শাহ"]),
  t("Bakalia", "Chattogram", ["বাকলিয়া"]),
  t("Bandar", "Chattogram", ["বন্দর"], undefined, true),
  t("Bayazid Bostami", "Chattogram", ["Bayazid", "বায়েজিদ"]),
  t("Chandgaon", "Chattogram", ["চান্দগাঁও"]),
  t("Chawkbazar", "Chattogram", ["Chowkbazar", "চকবাজার"], undefined, true),
  t("Double Mooring", "Chattogram", ["ডবলমুরিং"], ["agrabad", "আগ্রাবাদ"]),
  t("Halishahar", "Chattogram", ["হালিশহর"]),
  t("Khulshi", "Chattogram", ["খুলশী"]),
  t("Kotwali", "Chattogram", ["কোতোয়ালী"], undefined, true),
  t("Pahartali", "Chattogram", ["পাহাড়তলী"]),
  t("Panchlaish", "Chattogram", ["পাঁচলাইশ"], ["nasirabad", "নাসিরাবাদ"]),
  t("Patenga", "Chattogram", ["পতেঙ্গা"]),
  t("Sadarghat", "Chattogram", ["সদরঘাট"], undefined, true),
];

/** "Mirpur Road", "Uttara Bank", "Banani Super Market": the word names a street or business, not the location */
const NOT_A_LOCATION =
  "(?![\\s.-]*(?:road\\b|rd\\b|sarak\\b|sharak\\b|highway\\b|link\\b|bank\\b|tower\\b|plaza\\b|bhaban\\b|hotel\\b|bus\\b|রোড|সড়ক|ব্যাংক|টাওয়ার|প্লাজা|ভবন))";

const normalize = (s: string) => s.normalize("NFC").toLowerCase();

/** Position of the last standalone mention of any of the names, or -1 */
function lastMention(text: string, names: string[]): number {
  let last = -1;
  for (const name of names) {
    const escaped = normalize(name).replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/ /g, "\\s*");
    const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])${NOT_A_LOCATION}`, "gu");
    for (const m of text.matchAll(re)) last = Math.max(last, m.index);
  }
  return last;
}

export interface ThanaMatch {
  thana: string;
  district: string;
}

/**
 * Thana written in the address text, or null. A thana name beats a neighbourhood name; among
 * equals the later one wins, as Bangladeshi addresses run from specific to general.
 */
export function detectThanaFromText(address: string, districtHint: string = ""): ThanaMatch | null {
  const text = normalize(`${address || ""}, ${districtHint || ""}`);
  const written = DISTRICTS.filter((d) => lastMention(text, d) >= 0).map((d) => d[0]);

  let best: { entry: ThanaEntry; byName: boolean; at: number } | null = null;
  for (const entry of THANAS) {
    // "Mohammadpur, Magura" is not Dhaka's Mohammadpur; Tongi addresses often say Dhaka
    const districtOk =
      written.length === 0 ||
      written.includes(entry.district) ||
      (entry.district === "Gazipur" && written.includes("Dhaka"));
    if (!districtOk || (entry.needsDistrict && !written.includes(entry.district))) continue;

    const nameAt = lastMention(text, entry.names);
    const at = nameAt >= 0 ? nameAt : lastMention(text, entry.areas || []);
    if (at < 0) continue;

    const byName = nameAt >= 0;
    if (!best || (byName && !best.byName) || (byName === best.byName && at > best.at)) {
      best = { entry, byName, at };
    }
  }
  return best ? { thana: best.entry.thana, district: best.entry.district } : null;
}

/** "ঢাকা জেলা" -> "Dhaka District", "ঢাকা বিভাগ" -> "Dhaka Division". Anything else is returned unchanged. */
export function toEnglishAdminName(name: string, level: "district" | "division" | "thana"): string {
  if (!/[\u0980-\u09FF]/.test(name || "")) return name;
  const bare = normalize(name).replace(/\s*(জেলা|বিভাগ|থানা|উপজেলা)\s*$/u, "").trim();
  const same = (names: string[]) => names.some((n) => normalize(n) === bare);

  if (level === "thana") {
    return THANAS.find((e) => same(e.names))?.thana || name;
  }
  const hit = (level === "district" ? DISTRICTS : DIVISIONS).find(same);
  if (!hit) return name;
  return `${hit[0]} ${level === "district" ? "District" : "Division"}`;
}
