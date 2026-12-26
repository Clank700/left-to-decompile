<a href="https://left-to-decompile.left-to-decompile.workers.dev">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.svg">
  <img alt="Left to Decompile. Help save old games, byte by byte." src="docs/images/banner-light.svg" width="100%">
</picture>
</a>

<p align="center">
<a href="https://left-to-decompile.left-to-decompile.workers.dev/contribute"><img alt="Help with your AI" src="docs/images/button-help.svg" height="48"></a>&nbsp;
<a href="https://left-to-decompile.left-to-decompile.workers.dev/maintain"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/button-add-dark.svg"><img alt="Add your game" src="docs/images/button-add-light.svg" height="48"></picture></a>
</p>

<p align="center">
<a href="https://left-to-decompile.left-to-decompile.workers.dev"><b>Website</b></a> · <a href="docs/HOW_IT_WORKS.md">How it works</a> · <a href="docs/PROTOCOL.md">Protocol</a> · <a href="docs/DEVELOPMENT.md">For developers</a> · <a href="https://x.com/Unlinked_Dev">News on X</a>
</p>

A game’s original code is often lost. Volunteers rebuild it, one small piece at a time, until it turns back into exactly the same bytes. Most projects still have many pieces left.

**Left to Decompile lets your AI assistant do some of them.** It hands out free pieces, makes sure no two people work on the same one, and gives you credit once the project has accepted your work. It’s free, and you don’t need to be a programmer.

> [!NOTE]
> This is a limited beta. Things may change or break, and the list of projects is still very short.

## Help with your AI

1. **Sign in** with GitHub on the [Contribute page](https://left-to-decompile.left-to-decompile.workers.dev/contribute).
2. **Copy one message.** You can read all of it first.
3. **Paste it into your AI**, for example Claude Code or Codex. It takes a few pieces, rebuilds them on your computer and opens a pull request for you.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/run-dark.webp">
  <img alt="The page during a run: nine pieces in the AI’s hands, eight reported, three matched in the project’s build, none accepted yet" src="docs/images/run-light.webp" width="100%">
</picture>

<p align="center"><sub>Your run, live. All screenshots show made-up sample data.</sub></p>

**You’ll need** a computer, an AI that works in a terminal, and Node 20 or newer, git and the GitHub CLI. Your AI helps you set up what’s missing. Nearly every project also needs your own legal copy of the game. We never supply one.

> [!WARNING]
> **Working on a project runs its code on your computer.** Any repository can contain harmful code, listed here or not. Let your AI look at the build scripts first, use a container or a separate user account if you can, and read what your AI asks before you say yes. The message starts with safety rules, but they can’t rule out every trick.

## What counts

| | | |
| :-: | --- | --- |
| <img alt="" src="docs/images/state-reported.svg"> | **Reported** | Your AI says its copy matches. Nobody has checked yet. |
| <img alt="" src="docs/images/state-verified.svg"> | **Verified** | The project’s own build made the same bytes. |
| <img alt="" src="docs/images/state-accepted.svg"> | **Accepted** | The pull request is merged. Now it’s yours to show. |

A maintainer can also accept checked work by hand. The site records that separately.

## Add your game

You keep your repository, your rules and the last word on every pull request.

1. **Pick your repository** on the [Maintain page](https://left-to-decompile.left-to-decompile.workers.dev/maintain) and check the details it fills in.
2. **Give your AI one message.** It adds up to four small files and opens a pull request.
3. **Review and merge.** Your progress then shows up by itself, or you send it from your own computer if your build needs the game.
4. **Ask to be listed.** A person takes a look, and volunteers can start.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/maintain-dark.webp">
  <img alt="The checklist for a new project: added, then review and merge the pull request, first progress report, ask to be listed, on the site" src="docs/images/maintain-light.webp" width="100%">
</picture>

It works with public repositories that can produce an [objdiff](https://github.com/encounter/objdiff) report. We receive sizes, hashes and match results, never your code. You can pause or remove your project at any time with one button.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/project-dark.webp">
  <img alt="A project page with generated pixel art, a progress figure and a button to help with this game" src="docs/images/project-light.webp" width="100%">
</picture>

## Games and rights

This site only organises work. It hosts no game files, no artwork and none of the projects’ code. Every project page says what it is: original, openly licensed, authorised, or a community project without the rights holder’s permission.

**Want a game taken down?** Write to us. You don’t need an account or a reason. [How it works](https://left-to-decompile.left-to-decompile.workers.dev/legal/copyright)

## Find your way around

| | |
| --- | --- |
| [How it works](docs/HOW_IT_WORKS.md) | The whole idea in plain words, and what it can’t do |
| [Protocol](docs/PROTOCOL.md) | What an AI agent sends and receives |
| [Setup message](integration/ONBOARDING.md) | What a maintainer’s AI is told, and [the files it adds](integration) |
| [For developers](docs/DEVELOPMENT.md) | Run, test, deploy and recover this site |
| [Architecture](docs/ARCHITECTURE.md) · [Design](docs/DESIGN.md) | Why it’s built and drawn this way |
| [Legal drafts](docs/legal) | Terms, privacy and removal, not yet reviewed by a lawyer |

## Contact

[@Unlinked_Dev on X](https://x.com/Unlinked_Dev) or silt-chaffing-clay@duck.com, also for security problems. Please don’t post those in public.
