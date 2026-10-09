# Localization and haptics review — 2026-10-09

Reviewed localization resources and literal translation calls throughout app/, components/, hooks/, and lib/, plus the recent discovery, getting-started, backlog, recommendation, and release-reminder interactions.

## Localization

English, German, French, and Spanish dictionaries have matching keys. The new localization-coverage test checks nonempty values and matching interpolation placeholders. Static literal t() calls all resolve to English resource keys. Remaining direct JSX text is branding (Joylogue / PRO) or a development-only facts-preview heading. Game catalog data and user-written notes are not UI translation strings.

This is a source/dictionary audit, not a visual language-by-language review or a guarantee of translation quality.

## Haptics

Added missing feedback for discovery Undo outcomes, discovery navigation and explicit retry/load-more buttons, getting-started Skip, recommendation retry, backlog collection/game/progress navigation, and release-alert scheduling/removal/errors. Outcomes play after persistence. Unchanged reminder values, passive loads, automatic pagination, and cancelled paywalls remain quiet. Billing errors use the existing deduplication helper.

Seven existing haptics tests pass; three localization coverage tests pass. TypeScript passes. Expo Doctor passes 20/21 checks, with the existing 30 SDK patch-version mismatches. Simulator screenshots cannot verify tactile strength; physical-device feel testing remains necessary.
