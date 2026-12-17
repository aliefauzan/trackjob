# CV builder

This tool builds a two-page CV from two JSON files.
It writes HTML that you can paste into Google Docs, and a PDF.
It uses plain Node.js and has no npm dependencies.

- `master_data.json` holds all your facts: header, education, experience, projects, skills, and a bullet bank.
- A spec file selects the facts for one job.

## The one rule

Only put facts in the bank that you can prove.
Each bullet must have evidence: a repository, a commit, a certificate, a dashboard, or a reference.
If a job asks for a skill that you do not have, do not add it.
List that skill in `notClaimed` in the spec. The builder does not print that field.

## 1. Make your master data

```bash
cp tools/cv-builder/master_data.example.json tools/cv-builder/master_data.json
```

Replace the fictional person in `master_data.json` with your own data.
Git ignores this file, so your personal data stays on your computer.
The builder uses `master_data.json` when it exists.
If it does not exist, the builder uses `master_data.example.json`.

Each bullet has a key such as `antre.api`.
Put `**` around the words that must be bold.
Keep each bullet to one idea and a maximum of 120 characters.

## 2. Write a spec

Copy `spec.example.json` and change it for the job.

| Field | Meaning |
|---|---|
| `key` | File name of the output. |
| `headline` | A key from `headlines` in the master data, or your own text. |
| `sections` | Section order. Values: `education`, `experience`, `projects`, `awards`, `skills`. |
| `education`, `experience`, `projects` | Entry id, then the bullet keys for that entry. |
| `awards`, `skills` | List of ids. Leave the field out to print all of them. |
| `notClaimed` | Skills the job asks for that you do not have. Not printed. |

Run this command to see the bullet keys and entry ids that you can use:

```bash
node tools/cv-builder/cv_build.js bank
```

## 3. Build

```bash
node tools/cv-builder/cv_build.js tools/cv-builder/spec.example.json
node tools/cv-builder/cv_build.js tools/cv-builder/spec.example.json --no-pdf
```

The files go to `tools/cv-builder/out/`. Git ignores that folder.
The command prints JSON with `html`, `pdf`, `pdfPages`, and `warnings`.
The exit code is 2 when there are warnings.
Change the spec until `warnings` is empty.

The PDF step uses Google Chrome in headless mode.
The default path is `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.
Set `CHROME_PATH` to use a different Chrome or Chromium binary.
If Chrome is not found, the builder skips the PDF and adds a warning.

## Checks

The builder adds a warning for each of these conditions:

- The PDF has more than 2 pages.
- The spec has more than 5 projects.
- A project has fewer than 2 bullets or more than 3 bullets.
- An experience or education entry has more than 3 bullets.
- A bullet is longer than 120 characters.
- A bullet key is not in the master data.
- A bullet key is used two times.

## 4. Paste into Google Docs

1. Set the page to A4. Set the top and bottom margins to 1.27 cm.
2. Set the left and right margins to 1.1 cm. The tables are 530 pt wide and need this width.
3. Open `out/<key>.html` in a browser.
4. Select all, copy, then paste into the empty document.
5. Make sure that the email link works. Google Docs can remove `mailto:` links during a paste.
6. Count the pages in Google Docs. Google Docs shows text longer than Chrome does.
7. If an empty last paragraph makes a third page, remove that paragraph.

## Format

The HTML uses inline styles only, because Google Docs ignores style sheets.
The font is Arial. The name is 16 pt, section headers are 12 pt bold, and body text is 9 pt.
Each entry is a table with two columns: 380 pt and 150 pt.
Each plain text span has an explicit `font-weight:400;font-style:normal`.
Without that style, pasted text takes the format at the cursor.
