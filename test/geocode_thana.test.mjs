import test from "node:test";
import assert from "node:assert/strict";
import axios from "axios";

const { GoogleMapsAdapter } = await import("../dist/adapters/google_maps.js");
const { detectThanaFromText, toEnglishAdminName } = await import("../dist/bd_gazetteer.js");

let lastParams;
function mockGeocode({ sublocality, district = "Dhaka District", division = "Dhaka Division", locType = "GEOMETRIC_CENTER" }) {
  axios.get = async (url, config) => {
    assert.ok(String(url).includes("maps.googleapis.com/maps/api/geocode/json"), "no real network");
    lastParams = config.params;
    const components = [
      { long_name: district, types: ["administrative_area_level_2", "political"] },
      { long_name: division, types: ["administrative_area_level_1", "political"] },
    ];
    if (sublocality) components.unshift({ long_name: sublocality, types: ["sublocality_level_1", "political"] });
    return {
      status: 200,
      data: {
        status: "OK",
        results: [
          {
            formatted_address: "mock, Bangladesh",
            place_id: "mock",
            address_components: components,
            geometry: { location: { lat: 23.75, lng: 90.34 }, location_type: locType },
          },
        ],
      },
    };
  };
}
const geocode = (req) => new GoogleMapsAdapter("gmaps_test_key").validateAndGeocode(req);

test("Bosila/Mohammadpur: text beats Google's Hazaribag guess, admin names are English", async () => {
  mockGeocode({ sublocality: "Hazaribag", district: "ঢাকা জেলা", division: "ঢাকা বিভাগ" });
  const r = await geocode({ address: "3H Garden City, Bosila, Mohammadpur, Dhaka 1207" });
  assert.equal(r.thana_resolved, "Mohammadpur");
  assert.equal(r.thana, "Mohammadpur");
  assert.equal(r.thana_input, "Mohammadpur");
  assert.equal(r.district, "Dhaka District");
  assert.equal(r.division, "Dhaka Division");
  assert.ok(r.warnings.some((w) => w.includes("Hazaribag")));
  assert.equal(lastParams.language, "en");
  assert.equal(lastParams.region, "bd");
});

test("Bosila alone maps to Mohammadpur", async () => {
  mockGeocode({ sublocality: "Hazaribag" });
  const r = await geocode({ address: "Bosila, Dhaka" });
  assert.equal(r.thana_resolved, "Mohammadpur");
});

test("Dhanmondi: Mirpur Road is a street, not the thana", async () => {
  mockGeocode({ sublocality: "Kalabagan" });
  const r = await geocode({ address: "House 12, Road 5, Dhanmondi, Mirpur Road, Dhaka 1205" });
  assert.equal(r.thana_resolved, "Dhanmondi");
});

test("Mirpur 10", async () => {
  mockGeocode({ sublocality: "Kafrul" });
  const r = await geocode({ address: "Plot 4, Mirpur 10, Dhaka 1216" });
  assert.equal(r.thana_resolved, "Mirpur");
});

test("Chattogram address", async () => {
  mockGeocode({ sublocality: "Agrabad C/A", district: "চট্টগ্রাম জেলা", division: "চট্টগ্রাম বিভাগ" });
  const r = await geocode({ address: "12 Agrabad C/A, Chattogram" });
  assert.equal(r.thana_resolved, "Double Mooring");
  assert.equal(r.district, "Chattogram District");
  assert.equal(r.division, "Chattogram Division");
});

test("address with no thana keeps the geocoder's answer and leaves thana_input null", async () => {
  mockGeocode({ sublocality: "Banani" });
  const r = await geocode({ address: "Flat 3B, Green Valley, Dhaka" });
  assert.equal(r.thana_resolved, "Banani");
  assert.equal(r.thana_input, null);
});

test("caller's thana is reported as thana_input and never echoed into thana_resolved", async () => {
  mockGeocode({ sublocality: "Banani" });
  const r = await geocode({ address: "Flat 3B, Green Valley, Dhaka", thana: "Mohammadpur" });
  assert.equal(r.thana_input, "Mohammadpur");
  assert.equal(r.thana_resolved, "Banani");
});

test("fallback without a Maps key still reads the thana from the text", async () => {
  const saved = process.env.GOOGLE_MAPS_API_KEY;
  delete process.env.GOOGLE_MAPS_API_KEY;
  const adapter = new GoogleMapsAdapter("");
  if (saved) process.env.GOOGLE_MAPS_API_KEY = saved;
  const r = await adapter.validateAndGeocode({ address: "Agrabad" });
  assert.equal(r.thana_resolved, "Double Mooring");
  assert.equal(r.district, "Chattogram");
  assert.equal(r.needs_review, true);
});

test("detectThanaFromText: ambiguity, Bangla and word boundaries", () => {
  const thana = (s) => detectThanaFromText(s)?.thana ?? null;
  assert.equal(thana("Mohammadpur, Magura"), null);
  assert.equal(thana("Kotwali"), null);
  assert.equal(thana("Kotwali, Chittagong"), "Kotwali");
  assert.equal(thana("Uttara Bank, Sylhet"), null);
  assert.equal(thana("Chittagong Road, Jatrabari, Dhaka"), "Jatrabari");
  assert.equal(thana("Mirpurkandi"), null);
  assert.equal(thana("Cherag Ali, Tongi, Dhaka"), "Tongi");
  assert.equal(thana("বাড়ি ৫, বসিলা, মোহাম্মদপুর, ঢাকা"), "Mohammadpur");
});

test("toEnglishAdminName leaves English and unknown names alone", () => {
  assert.equal(toEnglishAdminName("Dhaka District", "district"), "Dhaka District");
  assert.equal(toEnglishAdminName("অজানা জেলা", "district"), "অজানা জেলা");
  assert.equal(toEnglishAdminName("কুমিল্লা জেলা", "district"), "Cumilla District");
});
