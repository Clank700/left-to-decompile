**DRAFT - not reviewed by a lawyer - not legal advice**

# Open Questions for a Lawyer

Draft version: 2026-12-26. These are questions for the operator to take to a qualified lawyer, not answers. They are listed roughly by urgency. Each one must be answered before the alpha is opened to the public, unless marked otherwise.

## 1. Operator identity and German law (Impressum)

- Is the operator bound by a legal notice (Impressum) duty for this site? If so, which details must be shown, and where?
- Does a free alpha count as a service run "in the course of business", and does that change the duty?
- **Decided on 2026-12-26: the operator stays anonymous.** The public pages name only the handle Unlinked_Dev, an email address and an X account; no real name or postal address is given anywhere. Some countries, Germany among them, may require the operator of a site like this to be identified with a name and address. What is the risk of not doing so, and is there a lawful way to stay unnamed (for example a representative or a service address)?
- The GDPR also expects the controller to be named in the privacy notice. Is a handle plus a working contact enough?
- Which jurisdiction and courts apply to users, and can they be fixed in the terms?

## 2. Reverse engineering and copyright (UrhG §69d, §69e)

- Does the interoperability exception in §69e UrhG cover decompiling a program to make matching source code, and under what conditions?
- Does §69d (lawful use, including what a licensee may do) apply to people working from a binary they own but did not license?
- **Community decompilations (new, most urgent).** The service now also lists projects without the rights holder's permission. It hosts no code or game files, says so on the project page, and removes a project on request. Can it still be liable, as a participant or by linking, for what happens in those repositories? Does collecting sizes, hashed identifiers and progress, or calling them "original bytes" anywhere, matter?
- Is the operator's review before listing a help or a harm? Reviewing may mean knowing.
- Is removing a project after an informal request enough, and how fast must it happen?
- What evidence should the operator require for "authorized by the rights holder"?
- Does coordinating, timing and tracking the work of many people change the analysis?
- Is a reconstructed source file that matches a binary a copy or a derivative of the original work, even if it was written by hand from observation?
- Which parts of the workflow (the target bytes, the fingerprints, the attempt history) could be seen as copying or as reproducing protected material?

## 3. Distributing reconstructed source

- Who distributes the reconstructed source: the maintainer through a pull request, or the service by linking to it? Does the service's role change its liability?
- Which licence applies to contributions? The terms do not yet grant one. Does the operator need a contributor licence or a grant from contributors?
- If a project is open-licensed, does its licence allow the decompiled and matched code to be redistributed?
- If a project is "authorized", what does the authorization need to permit (distribution, public display, commercial use)?

## 4. GDPR

- Is the operator the controller for the sign-in data, the public profiles, the audit log, and the statistics? Is any part of it processed on the operator's behalf by someone else?
- What is the legal basis for each purpose (sign-in, public profile, leaderboard, audit, statistics, retention)?
- Is a data protection impact assessment needed?
- Is the deletion feature enough for erasure? Submissions and outcome records stay, unlinked from visible identity. Is that anonymisation, or only pseudonymisation? What about audit entries that name a login?
- Do the fingerprints and identifiers (hashes of project names and target bytes) count as personal data? A fingerprint that is just a hash of the decimal size is guessable. Does that matter?
- Do Cloudflare and GitHub need signed data processing agreements? Which ones apply?
- Where do Cloudflare and GitHub process data, and which transfer mechanism covers any transfer outside the EU/EEA?
- What does Cloudflare observability (enabled in `wrangler.jsonc`) record, such as IP addresses or request paths? How long is it kept, and does it need to be disclosed?
- Are the session cookie and the short sign-in state cookie covered by the strictly-necessary exception, so that no consent banner is needed? Is that correct under German (TTDSG §25) and EU rules?
- What retention periods are proportionate for claims, submissions, outcome records, the audit log, and deleted-account placeholders?
- Public profiles are **on by default**. Is that acceptable, or should the default be off?
- The privacy notice gives plain reasons for each use, but no legal basis per purpose, no fixed retention periods and no named transfer mechanism. All three are open.
- Maintainers who delete their account keep their projects. Should projects be reassigned, paused, or removed?

## 5. Digital Services Act (EU)

- Is the service an "intermediary" or "hosting service" under the DSA? Does it need a notice-and-action mechanism, with a notice form, a confirmation to the reporter, and a statement of reasons to the affected user?
- Removal requests arrive by email or X, not by a form, and are handled by hand. What is the minimum acceptable process before opening the alpha?
- Does the service need an internal complaint-handling process, out-of-court dispute settlement information, or transparency reporting?
- Does the repository's size (small, free, alpha) change any of these duties?

## 6. Sending decompiled material to cloud AI services

- Contributors may send target-derived code, assembly or disassembly from their own tools to an AI provider. Does the operator have any duty to warn about this or to restrict it?
- Does sending a proprietary binary's disassembly to a third-party AI service breach the copyright owner's rights, or the licence of the binary, or the provider's terms?
- Should the terms require contributors to check the provider's terms and the project's licence first?
- Does the service itself ever receive such material? (The code, as written, receives only counts, identifiers and hashes, but confirm this against the final front end.)

## 7. Proprietary compilers and SDKs

- The matching process depends on the compiler and toolchain for each project. Can a contributor use a proprietary compiler or SDK under a licence that prohibits this use?
- Who is responsible if a project's toolchain is proprietary, and can the service document or require a licence check?
- Does the service need a rule on which toolchains are admitted?

## 8. Trademarks

- Project names, platform names and console names appear in listings. Is that nominative use, and is it acceptable without permission?
- The public recommendations name AI models (for example "Claude Haiku", "GPT Luna"). Are these trademarks, and how should they be used?
- The service name "Left to Decompile" and the abbreviation "LTD": is a clearance search needed?
- What is the process when a trademark owner objects?

## 9. Liability, warranties and terms

- Are the planned liability limits and "as is" wording enforceable under German law, including for consumers?
- The terms name no minimum age of their own, no liability limits, no governing law or courts, and no licence for contributions. Which of these are needed? Is a minimum age checked, and how?
- There is no counter-notice, repeat-infringer or false-complaint process beyond "write to us". Is one needed, with which deadlines?
- Does the terms wording on accepting project terms need a stronger click-through record (the code stores the accepted terms version and time)?
- What is the right process for changing the terms and for notifying users?

## 10. Export controls and sanctions

- Is there any need to check sanctions or export rules for an international user base, given that the code is publicly available?

## Known gaps in the repository

These are facts found while drafting, to take into account when answering the questions above:

- There is no in-app report or notice form. Removal goes by email or X; maintainers have a button.
- There is no formal appeal process; people are told to write to the contact address.
- The site sets no cookies besides sign-in. It keeps preferences (theme, sound, last choices) in the browser's local storage, which the privacy notice should mention once reviewed.
- The terms text in `src/shared/protocol.ts` is short and does not yet cover contributor licences, liability, governing law, or minimum age.
