/** Pure rules for /answers: which topic a question belongs to, its Indonesian name, and what is still unanswered. */

export const TOPICS = {
  location: "Izin kerja dan lokasi",
  salary: "Gaji dan waktu mulai",
  background: "Pendidikan dan pengalaman",
  personal: "Kontak dan data pribadi",
  consent: "Persetujuan",
  other: "Lainnya",
} as const;
export type Topic = keyof typeof TOPICS;
const ORDER = Object.keys(TOPICS) as Topic[];

/** The question decides first; the first match wins, so "consent to your interview being recorded" is not about experience. */
const BY_QUESTION: [RegExp, Topic][] = [
  [/consent|agree|privacy|automated screening|recorded|persetujuan|setuju|direkam/, "consent"],
  [/salary|compensation|\bctc\b|gaji|notice period/, "salary"],
  [/authori[sz]ed|work permit|right to work|sponsor|visa|relocat|currently based|where (are|do) you|address|postal|zip code|izin kerja|pindah|domisili|alamat|kode pos|onsite|on-site|remote|commut/, "location"],
  [/when can you (start|join)|start date|available|availability|kapan bisa|mulai kerja/, "salary"],
  [/phone|email|whatsapp|nationality|citizen|gender|marital|race|ethnicity|disabilit|veteran|religion|date of birth|full name|linkedin|github|portfolio|nomor hp|kewarganegaraan|jenis kelamin|agama|lahir/, "personal"],
  [/experience|education|universit|school|degree|major|field of study|gpa|graduat|language|english|proficien|scrum|agile|skill|certif|pengalaman|pendidikan|kuliah|jurusan|ipk|lulus|bahasa/, "background"],
];

const BY_TAG: Record<string, Topic> = {
  "work-auth": "location", location: "location", salary: "salary", availability: "salary", experience: "background", skills: "background",
  education: "background", language: "background", personal: "personal", contact: "personal", eeo: "personal", consent: "consent",
};

export function topicOf(question: string, tags: string | null): Topic {
  const q = question.toLowerCase();
  const hit = BY_QUESTION.find(([re]) => re.test(q));
  if (hit) return hit[1];
  for (const tag of (tags ?? "").split(",")) {
    const topic = BY_TAG[tag.trim().toLowerCase()];
    if (topic) return topic;
  }
  return "other";
}

/** Rows per topic in a fixed order, without empty topics. "Lainnya" is last. */
export function groupAnswers<T extends { question: string; tags: string | null }>(rows: T[]): { topic: Topic; label: string; rows: T[] }[] {
  return ORDER.map((topic) => ({ topic, label: TOPICS[topic], rows: rows.filter((r) => topicOf(r.question, r.tags) === topic) })).filter((g) => g.rows.length);
}

/**
 * Indonesian names of the questions TrackJob itself asks. The saved text stays English, because forms
 * are matched on it. Any other question is shown as it was asked.
 */
const NAMES: Record<string, string> = {
  "Are you legally authorized to work in the country of this job?": "Boleh kerja di negara lokernya?",
  "Are you legally authorized to work in Indonesia?": "Boleh kerja di Indonesia?",
  "Will you now or in the future require visa sponsorship?": "Butuh sponsor visa?",
  "Are you legally authorized to work in this country (outside Indonesia)?": "Boleh kerja di luar Indonesia?",
  "Do you require visa sponsorship to work in Indonesia?": "Butuh sponsor visa di Indonesia?",
  "Will you now or in the future require visa sponsorship to work outside Indonesia?": "Butuh sponsor visa di luar Indonesia?",
  "What is your nationality / citizenship?": "Kewarganegaraan",
  "Are you willing to relocate?": "Mau pindah kota?",
  "Where are you currently based?": "Tinggal di mana?",
  "What is your full address?": "Alamat lengkap",
  "What is your postal code / ZIP code?": "Kode pos",
  "What is your expected monthly salary?": "Gaji bulanan yang diharapkan",
  "What is your expected monthly salary (IDR)?": "Gaji bulanan, rupiah",
  "What is your expected monthly salary (USD) for a remote role?": "Gaji bulanan, remote luar negeri",
  "What is your expected salary?": "Gaji yang diharapkan",
  "What is your current or last monthly salary?": "Gaji bulanan sekarang atau terakhir",
  "What is your notice period?": "Masa notice",
  "When can you start?": "Kapan bisa mulai?",
  "How many years of professional work experience do you have?": "Lama pengalaman kerja",
  "How many years of work experience do you have?": "Lama pengalaman kerja",
  "Do you have experience working with Scrum / Agile?": "Pernah kerja pakai Scrum atau Agile?",
  "Which programming languages do you know?": "Bahasa pemrograman",
  "What is your highest level of education?": "Pendidikan terakhir",
  "Which university did you attend?": "Kampus",
  "What was your major / field of study?": "Jurusan",
  "What is your GPA?": "IPK",
  "When did you graduate?": "Kapan lulus?",
  "What is your English proficiency level?": "Level bahasa Inggris",
  "What is your phone number (digits only)?": "Nomor HP, angka saja",
  "How did you hear about this job?": "Tau loker ini dari mana?",
  "Why do you want to work here?": "Kenapa mau kerja di sini?",
  "What is your gender? (optional)": "Jenis kelamin",
  "What is your gender?": "Jenis kelamin",
  "What is your marital status?": "Status pernikahan",
  "What is your race / ethnicity?": "Ras atau etnis",
  "Do you have a disability?": "Punya disabilitas?",
  "Are you a protected veteran?": "Veteran militer?",
  "Which high school did you attend?": "SMA",
  "Do you consent to AI / automated screening of your application? (optional)": "Boleh disaring AI?",
  "Do you consent to your interview being recorded? (optional)": "Boleh interview direkam?",
};
const BY_KEY = new Map(Object.entries(NAMES).map(([q, name]) => [q.toLowerCase(), name]));

export const questionName = (question: string): string => BY_KEY.get(question.trim().toLowerCase()) ?? question;

const FILLER = new Set(["what", "which", "when", "where", "how", "why", "your", "you", "are", "the", "this", "that", "did", "does", "was", "for", "with", "and", "have", "many", "optional", "level", "now", "will"]);
const words = (s: string) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !FILLER.has(w)));

/** The same question in other words: most of what it asks about is shared. */
export function sameQuestion(a: string, b: string): boolean {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  let hit = 0;
  for (const w of A) if (B.has(w)) hit++;
  return hit / Math.max(A.size, B.size) >= 0.6;
}

/** `known` asks everything `question` asks, and maybe more: "expected salary" is covered by "expected monthly salary (IDR)". */
export function covers(known: string, question: string): boolean {
  const K = words(known);
  const Q = words(question);
  return sameQuestion(known, question) || (Q.size > 0 && [...Q].every((w) => K.has(w)));
}

/** Common questions that `known` does not cover yet, in the same words or close to it. */
export function openQuestions<T extends { question: string }>(common: T[], known: string[]): T[] {
  return common.filter((c) => !known.some((q) => sameQuestion(c.question, q)));
}
