import fs from "node:fs";
import path from "node:path";

function flattenKeys(obj: Record<string, unknown>, prefix = ""): Map<string, string> {
  const map = new Map<string, string>();
  for (const [k, v] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [nestedK, nestedV] of flattenKeys(v as Record<string, unknown>, fullKey)) {
        map.set(nestedK, nestedV);
      }
    } else {
      map.set(fullKey, String(v ?? ""));
    }
  }
  return map;
}

function main() {
  const arPath = path.join(process.cwd(), "messages", "ar.json");
  const enPath = path.join(process.cwd(), "messages", "en.json");

  const ar = flattenKeys(JSON.parse(fs.readFileSync(arPath, "utf8")));
  const en = flattenKeys(JSON.parse(fs.readFileSync(enPath, "utf8")));

  const missingInEn = [...ar.keys()].filter((k) => !en.has(k));
  const missingInAr = [...en.keys()].filter((k) => !ar.has(k));
  const emptyAr = [...ar.entries()].filter(([, v]) => v.trim() === "").map(([k]) => k);
  const emptyEn = [...en.entries()].filter(([, v]) => v.trim() === "").map(([k]) => k);

  if (missingInEn.length || missingInAr.length || emptyAr.length || emptyEn.length) {
    console.error("i18n validation failed:", { missingInEn, missingInAr, emptyAr, emptyEn });
    process.exit(1);
  }

  console.log(`i18n check passed: ${ar.size} translation keys verified in both ar and en.`);
}

main();
