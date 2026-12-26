**DRAFT - not reviewed by a lawyer - not legal advice**

# Terms of Use (draft)

Draft version: 2026-12-26. Terms text shown to project maintainers in the app: `TERMS_VERSION` in `src/shared/protocol.ts`.

## 1. What the service is

Left to Decompile ("LTD", "the service") is a free alpha. It coordinates AI-assisted matching-decompilation work on public GitHub repositories. It helps people split work into tasks, reserve tasks, record outcomes, and see progress.

- The service does **not** host source code, assembly, binaries, ROMs or game assets. Matching is checked by the project's own build and comparison tools, run by the project's maintainers and CI.
- Work happens in your own tools and on your own machine. The service receives only the structured data listed in the [privacy notice](/legal/privacy).
- The operator goes by "Unlinked_Dev". Contact: silt-chaffing-clay@duck.com or [@Unlinked_Dev on X](https://x.com/Unlinked_Dev).

## 2. Accounts and sign-in

- You sign in with GitHub. The service does not ask for any GitHub permission scope.
- You need to be old enough to have a GitHub account under GitHub's own terms.
- You are responsible for everything done with your account and with any API token you create.
- Keep API tokens secret. A token is shown once. Revoke any token you no longer use.
- You can delete your account in the app. See the privacy notice for what that does.

## 3. Projects

- A project is admitted as **original work**, **openly licensed**, **authorized by the rights holder**, or a **community decompilation**. The maintainer says which when registering. The operator reviews each project before it is listed, records what it accepts, and shows it on the project page.
- **Community decompilation** means volunteers rebuild a program's source code without permission from its rights holder. For these projects the service only coordinates who works on what. It hosts none of their code and no game files, and listing one is not a statement that the project is lawful or approved by anyone.
- Anyone can ask for a project to be removed, and a maintainer can remove their own at any time. See [how to ask](/legal/copyright).
- A project must be a public GitHub repository, and the person registering it must be an administrator of that repository.
- Maintainers accept the terms version shown in the app when registering a project. In summary: contributions are expected to be AI-assisted; the maintainer remains responsible for reviewing and accepting contributions and for source quality and project standards.
- The operator may pause, suspend or reject any project at any time.

## 4. Contributing

- A task reservation (a "claim") is a time-limited lease. It lasts 30 minutes and can be renewed up to 6 hours in total. After that the task can be taken by someone else.
- An outcome you report as "matched" is recorded as **reported**. It becomes **verified** when the project's verification step (a maintainer sync, or a CI run on the default branch) shows the function matched.
- It becomes **accepted** only when it is verified and a linked pull request, opened by you and containing your claim id, is merged into the default branch. A maintainer may also accept it manually; the service records that as maintainer-attested.
- Reported matches with no linked pull request expire after 48 hours.
- Model names and effort levels are **self-reported**. The service does not check them.
- Self-accepted work is recorded as such and counts like other credit.

## 5. Acceptable use

See [Acceptable use](/legal/acceptable-use). Breaking those rules can lead to suspension of your account or projects.

## 6. Availability and changes

- This is an alpha. It may change, be interrupted, reset or shut down without notice. The operator may close intake for new projects or new contributors.
- Daily and per-user limits apply (for example, claims per day and active tasks). They can change.
- Data may be lost in an alpha. Keep your own copies of anything important, and use the export feature.

## 7. Your content and licences

- The service stores the structured records described in the privacy notice. It does not store your source code. Code you submit goes to the target repository on GitHub, under that repository's licence and rules.
- The service claims no rights in your contributions.

## 8. No warranty, liability

The service is provided "as is", without warranty of any kind. Nothing here limits rights that the law gives you and that cannot be waived.

## 9. Changes to these terms

The operator may publish a new version. Maintainers accept the version in effect when they register a project. The draft version at the top of this page shows its date.
