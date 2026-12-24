import { PageHead } from "@/components/ui";
import { NewJobForm } from "./form";

export const metadata = { title: "Tambah loker" };

export default function NewJobPage() {
  return (
    <>
      <PageHead back={{ href: "/jobs", label: "Loker" }} title="Tambah loker sendiri" sub="Buat loker dari teman, recruiter, atau situs perusahaan" />
      <NewJobForm />
    </>
  );
}
