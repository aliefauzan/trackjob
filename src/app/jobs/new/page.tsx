import { PageHead } from "@/components/ui";
import { getProfile } from "@/lib/settings";
import { NewJobForm } from "./form";

export const metadata = { title: "Tambah loker" };

export default async function NewJobPage() {
  const { cv } = await getProfile();
  return (
    <>
      <PageHead back={{ href: "/jobs", label: "Loker" }} title="Tambah loker sendiri" sub="Buat loker dari teman, recruiter, atau situs perusahaan" />
      <NewJobForm hasCv={!!cv} />
    </>
  );
}
