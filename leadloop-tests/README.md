# LeadLoop tests

Checks used while building the LeadLoop plugin. They are development tools and are not part of the plugin zip.

## What you need

- Node.js with Playwright installed globally (`npm i -g playwright`) and Google Chrome.
- PHP 7.4 or newer on the command line.
- For the `site/` tests: a local WordPress site with LeadLoop active, an administrator login, and a local mail catcher with the Mailpit API (the email checks read the sent emails from it).

Never run the `site/` tests on a live site. They create and delete forms, contacts, tags, workflows and pages, and they send emails.

## Settings

The site tests read everything site-specific from environment variables:

| Variable | Meaning |
|---|---|
| `WP_SITE` | Address of the local site, for example `http://my-site.local` |
| `WP_USER` | Administrator user name (default `admin`) |
| `WP_PASS` | Administrator password |
| `MAILPIT_API` | Mailpit API address, for example `http://localhost:8025/api/v1` |
| `NODE_PATH` | Output of `npm root -g`, so Node finds the global Playwright |

## unit/ (no WordPress needed)

| Command | Checks |
|---|---|
| `php unit/backend-test.php <plugin-dir>` | Calculator, result rounding, form sanitizer, validator and workflow step sanitizer |
| `node unit/formula-test.js <plugin-dir>` | The JavaScript formula evaluator and result rounding against the same cases as PHP |

## site/ without a WordPress site

These two load the plugin's real classes through small stubs and run the real scripts in headless Chrome.

| Command | Checks |
|---|---|
| `node site/frontend-qa.js <plugin-dir> <php-exe>` | Front-end form: rendering, validation, live calculation, submit, responsive widths |
| `node site/builder-qa.js <plugin-dir> <php-exe>` | Form builder: adding, editing, sorting, saving, responsive widths |

## site/ on a local WordPress site

Run from the `site/` folder. Each script prints `PASS` / `FAIL` lines and a total.

| Script | Checks | Leaves behind |
|---|---|---|
| `e2e.js` | Build a form, place it on a page, submit as a visitor, emails, submissions screens | One form, one page, one contact (remove with `e2e-extra.js <form-id> <page-id>` or `cleanup-debris.js`) |
| `e2e-part2.js` | Copy button, delete flows, narrow widths. Run after `e2e.js` | Nothing new |
| `e2e-ratelimit.js` | Submission rate limit | Nothing |
| `e2e-phase2.js` | Contacts, tags, timeline, CSV export | Nothing |
| `e2e-form-emails.js` | Admin notification and auto-reply | Nothing |
| `e2e-engine.js` | Workflow triggers, steps, conditions, waits, loop guard | Stamped throwaway data; check with `inventory.js` |
| `e2e-workflows-ui.js` | Workflow list, editor, activity view, responsive widths | Nothing |
| `e2e-webhook.js` | Webhook step. Opens a listener on port 8080 of this computer | Nothing |
| `e2e-fixes.js` | Fixes made after the code review | Nothing |
| `e2e-fixes2.js` | Fixes made after the second code review: loop guard across scheduled runs, searches with `&` and `#`, style limits, nested values, numbers that are not finite. Takes about six minutes | Nothing |
| `e2e-privacy.js` | Personal data export and erase, also for submissions whose contact was deleted | Nothing |
| `e2e-extra.js <form-id> <page-id>` | "New contact" trigger with a tag condition; removes the form and page of `e2e.js` | Nothing |
| `e2e-uninstall.js <plugin-dir> <backup-dir>` | Full uninstall cycle. Deletes the plugin and ALL its data, then restores the folder from the backup | An empty plugin install |
| `builder-notice-check.js` | Notices of other plugins stay outside the builder | Nothing |
| `ui-mobile.js <output-dir>` | Admin list screens at 390px: screenshots and overflow | Nothing |

Helpers:

| Script | Does |
|---|---|
| `inventory.js` | Lists the LeadLoop data on the site (read-only) |
| `cleanup-debris.js` | Removes forms, contacts and pages left by `e2e.js` |
| `demo-setup.js` | Builds a demo: one form on a private page, four workflow recipes, three sample people |
| `demo-clear.js` | Removes that demo |
| `doc-shots.js <output-dir>` | Re-creates the 21 documentation screenshots. Run `demo-clear.js` first, because it uses the same sample people |

Screenshots written by the scripts are ignored by git.
