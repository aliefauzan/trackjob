import * as repo from "@/lib/repo";
import { getConfig } from "@/lib/settings";
import { ApplicantForm } from "./applicant-form";

export const metadata = { title: "Data diri" };

export default async function ApplicantPage() {
  const [applicant, answers] = await Promise.all([getConfig("applicant"), repo.listAnswers()]);
  return <ApplicantForm initial={applicant} answers={answers.filter((a) => a.answer.trim()).length} />;
}
