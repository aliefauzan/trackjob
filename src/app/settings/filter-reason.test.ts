import { expect, it, vi } from "vitest";
import { searchConfigSchema } from "@/lib/config";
import { filterReason } from "@/lib/filters";
import { exampleText, reasonText } from "./filter-reason";

vi.mock("@/lib/repo", () => ({}));
vi.mock("@/lib/settings", () => ({ getConfig: vi.fn() }));

const job = { title: "Senior Backend Engineer", company: "Acme", seniority: "Director", description_text: "We need PHP and 7+ years of experience working with it." };
const cfg = (patch: object) => searchConfigSchema.parse(patch);

it("puts every reason the filters can give into Indonesian", () => {
  const all: [object, string][] = [
    [{ excludeTitleKeywords: ["Senior"] }, 'judulnya ada "Senior"'],
    [{ excludeCompanies: ["Acme"] }, "perusahaan Acme lo buang"],
    [{ excludeSeniority: ["director"] }, "levelnya Director"],
    [{ excludeDescriptionKeywords: ["PHP"] }, 'isinya ada "PHP"'],
    [{ maxYearsRequired: 4 }, "minta pengalaman 7 tahun"],
    [{ requireAnyKeywords: ["Haskell"] }, "nggak ada kata yang wajib"],
  ];
  for (const [patch, text] of all) expect(reasonText(filterReason(job, cfg(patch))!)).toBe(text);
});

it("translates an example line and leaves what it does not know", () => {
  expect(exampleText('Lead: Data @ Foo: Bar: title contains "Lead"')).toBe('Lead: Data, Foo: Bar: judulnya ada "Lead"');
  expect(exampleText("something else")).toBe("something else");
});
