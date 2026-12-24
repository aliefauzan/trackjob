# TrackJob Autofill (Chrome extension)

Fills job application forms on any site from your TrackJob data, then stops. You review and click Submit.

- **Contact fields** (name, email, phone, city, LinkedIn, GitHub, website, salary, notice period, …) come from *Profil dan CV → Data diri*. Anything empty there is taken from your **master CV** (name, email, phone, city, links).
- **Screening questions** are answered from your *Jawaban form* (the Answer Bank), with the same matching the LinkedIn assistant uses (`src/lib/apply/answers.ts`).
- **CV facts**: university, degree, major, graduation year, GPA, current company and title, summary, skills, languages and certifications are read straight from your master CV. Your Answer Bank wins if it has its own answer. Yes/No questions are never answered from the CV.
- **It learns from you.** Fields it couldn't fill get an orange outline. When you fill one, your answer is saved to TrackJob: standard fields (phone, city, salary, notice period, …) to *Profil dan CV → Data diri*, everything else to the *Answer Bank* (tagged `extension,learned`). Next form, they fill themselves. It never overwrites an answer you already had (only the one it saved a moment earlier, if you correct it), and skips answers that name the company, since those wouldn't fit the next employer.
- **CV and cover letter PDFs**: pick the TrackJob job in the popup (it's usually matched from the page URL) and the tailored PDFs are attached to the upload fields.
- Works with text fields, dropdowns, Yes/No radio groups and typeahead fields, including React-controlled forms (Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Workable, company career pages) and forms embedded in iframes.

What it never does: click Submit, overwrite something you typed, tick consent checkboxes, or send data anywhere except your own TrackJob.

## Install

1. Open `chrome://extensions` (also works in Edge, Brave, Arc).
2. Turn on **Developer mode**, click **Load unpacked**, pick this `extension/` folder.
3. Open the extension's **Setelan** (right-click the icon → Options) and enter your TrackJob URL, e.g. `http://127.0.0.1:3000` (the default) or your tunnel domain. Click **Simpan dan tes**.
4. Make sure you're logged in to TrackJob in the same browser. The extension uses that session; it stores no password or token.

After pulling a new version of TrackJob, restart the web app so the `/api/extension` routes exist, and click the reload icon on the extension card.

## Use

1. Open the job's application form (click *Apply* on the company site first).
2. Click the TrackJob icon → check the job picked for the PDFs → **Isi halaman ini**. Or press **Alt+Shift+F** to fill with the auto-matched job.
3. Green outline = filled by TrackJob, check it. Orange outline = needs you. A panel in the corner lists what's left.
4. Submit yourself, then click **Sudah gw kirim** in the popup so TrackJob records it and sets the follow-up.

## How it fits together

```
popup / Alt+Shift+F
   └─► background.js (service worker)
          ├─ GET  /api/extension           your name + jobs with tailored PDF links
          ├─ injects lib/match.js + content.js into every frame of the tab
          │     content.js: scan empty fields → label text per field
          ├─ POST /api/extension/answers   labels → answers from Profile, Answer Bank, master CV
          │     content.js: fill, highlight, attach PDFs, show summary panel
          ├─ POST /api/extension/learn     what you typed into the orange fields → Profile / Answer Bank
          ├─ GET  /api/files?name=…        the PDFs, as your session
          └─ POST /api/extension/applied   move the job to Applied
```

The extension only gets access to a page when you click its button or shortcut (`activeTab`), plus the common ATS domains so it can reach forms embedded in iframes. *Setelan → Isi form titipan di situs mana aja* widens that if a company embeds its form from another domain.

The API routes accept only requests carrying the `x-trackjob-extension` header from an extension origin, with your normal TrackJob session. Web pages can't call them: the custom header forces a CORS preflight that is never answered, and the session cookie is `SameSite=Lax`.

## Tests

`extension/lib/match.test.ts` covers label cleaning, option picking ("Yes, I am authorised" → *Yes*, "Bachelors degree" → *Bachelor's Degree*), CV vs cover-letter upload detection and matching the page to a TrackJob job. Run with `pnpm test` from the repo root.
