import { Tabs } from "./ui";

/** The three pages about the user: CV, Data diri, Jawaban form. `answers` is how many are saved. */
export function ProfileTabs({ active, answers }: { active: "cv" | "data" | "answers"; answers: number }) {
  return (
    <div className="mb-6">
      <Tabs
        label="Profil"
        items={[
          { href: "/profile", label: "CV", active: active === "cv" },
          { href: "/profile/data", label: "Data diri", active: active === "data" },
          { href: "/answers", label: "Jawaban form", count: answers, active: active === "answers" },
        ]}
      />
    </div>
  );
}
