/**
 * Fill a new TrackJob account so it is useful right away. setup.sh runs this once;
 * it is safe to run again (it only fills what is still empty).
 *
 *   pnpm firstrun                       switch on the free job sources
 *   pnpm firstrun --cv ~/cv.pdf         also import the CV and pick search keywords from it
 *   pnpm firstrun --cv <link>           the CV can be a PDF, a Word .docx, a .txt file,
 *                                       or a public Google Docs link (with ?tab=… for one tab)
 *   pnpm firstrun --location Singapore  location for the suggested search keywords (default Indonesia)
 *
 * The CV import and the keywords use the selected AI assistant: log in to it first (`pnpm check` says how).
 */
import os from "node:os";
import path from "node:path";
import nextEnv from "@next/env";
import { runAsOwner } from "../lib/auth";
import { fullLink } from "../lib/cv/safe-href";
import { readCvSource } from "../lib/cv/read-source";
import { closeDb, getDb } from "../lib/db";
import { failureReason } from "../lib/task-failure";
import { applySourcePreset, setKeywordsFromCv } from "../lib/onboarding";
import { getConfig, getProfile, setConfig } from "../lib/settings";

nextEnv.loadEnvConfig(process.cwd());

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}
const log = (m: string) => console.log(`[firstrun] ${m}`);

async function main() {
  const [owner] = await getDb()<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Run ./setup.sh, which creates the local account.");
  await runAsOwner(owner.id, async () => {
    const cvArg = arg("--cv");
    if (cvArg) {
      const isLink = /^https?:\/\//i.test(cvArg.trim());
      const source = isLink ? cvArg.trim() : path.resolve(cvArg.replace(/^~(?=\/)/, os.homedir()));
      if ((await getProfile()).cv) log("A master CV is already saved: kept as it is.");
      else {
        try {
          const { importCv } = await import("../lib/pipeline");
          const res = await importCv(await readCvSource(source), log);
          log(`CV imported: ${res.name}, ${res.experience} experience entries.`);
        } catch (e) {
          log(`CV import failed: ${failureReason((e as Error).message)} Import it later in the app: Profil dan CV.`);
        }
      }
    }
    const profile = await getProfile();
    if (profile.cv) {
      // Applicant details from the CV, only where they are still empty.
      const a = await getConfig("applicant");
      const link = (re: RegExp) => fullLink(profile.cv!.contact.links.find((l) => re.test(l.url) || re.test(l.label))?.url ?? "");
      const filled = {
        ...a,
        fullName: a.fullName || profile.cv.name,
        email: a.email || profile.cv.contact.email,
        phone: a.phone || profile.cv.contact.phone,
        city: a.city || profile.cv.contact.location,
        linkedinUrl: a.linkedinUrl || link(/linkedin/i),
        githubUrl: a.githubUrl || link(/github/i),
        portfolioUrl: a.portfolioUrl || link(/portfolio|website|site/i),
      };
      if (JSON.stringify(filled) !== JSON.stringify(a)) {
        await setConfig("applicant", filled);
        log("Applicant details filled from the CV. Check them in Profil dan CV.");
      }
      try {
        const kw = await setKeywordsFromCv(arg("--location") ?? "Indonesia");
        if (kw.length) log(`Search keywords from your CV: ${kw.join(", ")}. Change them in Pengaturan.`);
      } catch (e) {
        log(`Could not suggest keywords: ${(e as Error).message.split("\n")[0].slice(0, 160)}. Set them in Pengaturan.`);
      }
    } else log("No master CV yet. Upload one in the app (Profil dan CV): scores and tailored CVs need it.");

    const preset = await applySourcePreset();
    log(preset.sources.length || preset.companiesAdded ? `Job sources on: ${preset.sources.join(", ") || "(already on)"}. Career boards added: ${preset.companiesAdded}.` : "Job sources were already on.");
    log("Next in the app: answer the common form questions once (Jawaban form), so forms fill themselves.");
  });
}

main()
  .catch((e) => {
    console.error(`[firstrun] ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
