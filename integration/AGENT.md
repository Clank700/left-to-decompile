# Project Agent Instructions

## Prerequisites

List required tools, SDKs, assets, environment variables, and setup steps. Warn agents that repository build scripts run untrusted code; inspect scripts and dependencies before running them.

## Supported versions/architectures

Document supported game, compiler, SDK, platform, and architecture versions.

## Toolchain and build

Point to the canonical toolchain setup and existing build scripts. Preserve compiler flags and build behavior.

## Task identification

LTD hands out opaque ids. Map them to local names with `ltd.mjs claim --report <objdiff report.json>`
(derivation: the protocol at `<server>/docs`). Names stay on your machine.

## Matching procedure

Follow the project's established symbol matching and decompilation procedure. Do not claim a match without the required binary evidence.

## Regression verification

Run the relevant existing build and verification steps, and state exactly what each result proves.

## Naming and coding conventions

Follow existing project naming, formatting, architecture, and documentation conventions.

## Dependency restrictions

Avoid new dependencies unless project maintainers approve them. Do not change compile behavior.

## PR rules

Report `matched` to LTD first, then open the pull request, then link it with `ltd.mjs pr`. The PR body MUST contain a line in this exact form: `LTD-Claim: <claim_id>`. State that the contribution is AI-assisted and LTD-coordinated. Follow all normal project review and testing requirements.

## AI disclosure

Disclose the use of AI assistance in the pull request and describe any material AI-generated changes. The maintainer is responsible for reviewing and accepting the contribution.
