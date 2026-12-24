# LeadLoop – Form Builder & Automation

Build forms with drag and drop, place them anywhere with a shortcode, save every submission as a contact, and follow up automatically with workflows. Everything runs inside your own WordPress site: no outside account and no monthly fee.

This guide walks through the plugin screen by screen, using one example: a "Quote request" form for a cleaning service.

## Contents

1. [Install](#1-install)
2. [Build a form](#2-build-a-form)
3. [Add a calculation](#3-add-a-calculation)
4. [Form settings, emails and style](#4-form-settings-emails-and-style)
5. [Put the form on a page](#5-put-the-form-on-a-page)
6. [Read submissions](#6-read-submissions)
7. [Contacts and tags](#7-contacts-and-tags)
8. [Workflows (automation)](#8-workflows-automation)
9. [Good to know](#9-good-to-know)
10. [For developers](#10-for-developers)

## 1. Install

1. Copy the `leadloop` folder into `wp-content/plugins/`.
2. In WordPress, open **Plugins** and activate **LeadLoop**.
3. A **LeadLoop** menu appears with: All Forms, Add New, Submissions, Contacts, Tags and Workflows.

Requires WordPress 6.0 or newer and PHP 7.4 or newer.

## 2. Build a form

Open **LeadLoop > Add New**.

![Form builder with a Dropdown field selected](docs/screenshots/02-builder-fields.png)

- **Left:** the field types. Click one, or drag it into the form.
- **Middle:** your form. Drag a field by its handle to move it, or use the arrows. The other two icons copy and delete the field.
- **Right:** the settings of the field you clicked: label, placeholder, help text, required, and full or half width.

There are 10 field types: Text, Email, Phone, Number, Paragraph, Dropdown, Single Choice, Checkboxes, Date and Calculation.

For Dropdown, Single Choice and Checkboxes you list the options. Each option can have a **value**, which is the number a calculation uses when that option is chosen. In the example, "Deep clean" has the value 150.

Give the form a name at the top and press **Save form**.

## 3. Add a calculation

A Calculation field shows a total that updates while the visitor fills in the form.

![Calculation field with its formula](docs/screenshots/03-builder-calculation.png)

- Write the formula with field tags, for example `{select_1} * {number_1}`. Click a field under **Insert a field** to add its tag.
- You can use `+`, `-`, `*`, `/` and parentheses.
- Number fields use the number typed in. Dropdown, Single Choice and Checkboxes use the value of the chosen option.
- The builder tells you whether the formula is valid.

The total is worked out again on the server when the form is sent, so a visitor cannot change it.

## 4. Form settings, emails and style

The tabs on the right apply to the whole form.

**Settings** – the button text, the message shown after sending, and whether people who submit are saved as contacts. Tags typed under "Tags to add" are put on the contact each time this form is submitted.

![Settings tab](docs/screenshots/04-builder-settings.png)

**Emails** – a notification to you for each submission, and an optional confirmation email to the visitor. Subjects and the confirmation message can use merge tags such as `{form_title}`, `{site_name}`, `{all_fields}` and one tag per field.

![Emails tab](docs/screenshots/05-builder-emails.png)

**Style** – colours, corner roundness, text size, spacing, form width and a full-width button option.

![Style tab](docs/screenshots/06-builder-style.png)

## 5. Put the form on a page

Every form has a shortcode. Copy it from **LeadLoop > All Forms** or from the top of the builder.

![Forms list with the shortcode](docs/screenshots/01-forms-list.png)

Paste the shortcode into any page, post or area that accepts shortcodes:

```
[leadloop id="123"]
```

This is how the example form looks to a visitor. The total is calculated live.

![The form on a page](docs/screenshots/07-form-on-page.png)

Missing or wrong answers are marked next to the field:

![Validation messages](docs/screenshots/09-form-validation.png)

After a successful submission the form is replaced by your success message:

![Success message](docs/screenshots/08-form-success.png)

## 6. Read submissions

**LeadLoop > Submissions** lists everything that was sent, newest first. Choose a form to filter the list and to export it as a CSV file.

![Submissions list](docs/screenshots/10-submissions.png)

Open a submission to see every answer, the page it was sent from and the contact it belongs to.

![One submission](docs/screenshots/11-submission-detail.png)

## 7. Contacts and tags

Each submission that contains an email address or a phone number creates a contact, or updates the existing one. A returning person is recognised by email address first and by phone number second, so one person stays one contact.

![Contacts list](docs/screenshots/12-contacts.png)

You can search, filter by tag and export the list as a CSV file.

Open a contact to edit the details, add or remove tags by hand, and read the timeline: every submission, every tag, and every workflow the contact entered.

![Contact with its timeline](docs/screenshots/13-contact-timeline.png)

**LeadLoop > Tags** lists all tags with the number of contacts that carry each one.

![Tags](docs/screenshots/14-tags.png)

## 8. Workflows (automation)

A workflow does the follow-up for you. It has one **trigger** (what starts it) and a list of **steps** that run from top to bottom for each contact.

Open **LeadLoop > Workflows** and press **Add New Workflow**.

![Workflow editor](docs/screenshots/16-workflow-editor.png)

The example workflow reads: when the Quote request form is submitted, email the contact; only if the estimated total is greater than 300, tag the contact "big job", wait 2 days, send a second email and send the contact to another system.

### Triggers

- A form is submitted (any form, or one you choose).
- A tag is added to a contact (any tag, or one you choose).
- A tag is removed from a contact (any tag, or one you choose).
- A new contact is created.

### Steps

Press **Add a step** at the end, or the **+** between two steps.

![Add a step menu](docs/screenshots/20-workflow-add-step-menu.png)

**Send an email** – to the contact or to another address. Click a merge tag to insert it; it is replaced with the real value when the email is sent.

![Email step](docs/screenshots/17-workflow-email-step.png)

**Add tags / Remove tags** – puts tags on the contact or takes them off. This can start another workflow that is triggered by that tag.

**Wait** – pauses for a number of minutes, hours or days before the next step.

**Continue only if** – checks a rule. If the rule is not true, the workflow stops for that person. Rules can look at the contact's tags, or at an answer of the form that started the workflow (equals, does not equal, contains, is greater than, is less than, is empty, is not empty).

![Condition step](docs/screenshots/18-workflow-condition-step.png)

**Send a webhook** – sends the contact to another app or service. Paste the webhook address that app gives you.

![Webhook step](docs/screenshots/19-workflow-webhook-step.png)

The data is sent as JSON with a POST request:

```json
{
  "workflow": { "id": 12, "name": "Welcome new leads" },
  "contact": {
    "id": 34,
    "name": "Sarah Miller",
    "email": "sarah.miller@example.com",
    "phone": "+15550101201",
    "tags": ["new lead", "big job"]
  },
  "submission": {
    "id": 56,
    "form_id": 7,
    "form_title": "Quote request",
    "fields": [
      { "id": "text_1", "label": "Full name", "type": "text", "value": "Sarah Miller" }
    ]
  },
  "site_url": "https://example.com/"
}
```

`submission` is `null` when the workflow was not started by a form. If the webhook fails, the workflow carries on with the next step and the result is written in the history.

### Switch it on and watch it work

Use the switch at the top of the editor, or in the list, to turn a workflow on or off. The list also shows how many contacts are in each workflow.

![Workflows list](docs/screenshots/15-workflows-list.png)

Click the numbers under **Runs** to open the activity view: who entered the workflow, where they are now, when the next step is due, and a history of what happened.

![Workflow activity](docs/screenshots/21-workflow-activity.png)

## 9. Good to know

- A workflow runs only while it is switched on, and only for people saved as a contact. A submission with no email address and no phone number does not start a workflow.
- Waits rely on WordPress's scheduled tasks (WP-Cron), which only run when someone visits the site. On a quiet site the step after a wait can start late. A real server cron job that calls `wp-cron.php` every minute makes the timing reliable.
- When a workflow is switched off, contacts waiting in it are stopped when their wait ends.
- Spam protection: a hidden honeypot field, a security token fetched at submit time (so forms work on cached pages), and a limit of 5 submissions per visitor per form in 10 minutes.
- The form needs JavaScript to submit.
- Deleting the plugin from the Plugins screen removes all forms, submissions, contacts, tags, workflows and their history.

## 10. For developers

| Hook | Type | What it is for |
|---|---|---|
| `leadloop_submission_created` | action | Fires after a submission is saved. Receives the submission ID, form, answers and contact ID. |
| `leadloop_contact_created` | action | Fires after a new contact is created. |
| `leadloop_tag_added` / `leadloop_tag_removed` | action | Fire when a tag is put on or taken off a contact. Receive the contact ID and tag ID. |
| `leadloop_webhook_payload` | filter | Changes the data a webhook step sends. |
| `leadloop_rate_limit` | filter | Submissions allowed per visitor per form (default 5). |
| `leadloop_rate_limit_window` | filter | Length of the rate-limit window in seconds (default 600). |
| `leadloop_client_ip` | filter | The visitor IP used for rate limiting, for sites behind a proxy. |
| `leadloop_capability` | filter | The capability needed to manage the plugin (default `manage_options`). |

Bundled library: SortableJS 1.15.6 (MIT License), used for drag and drop in the form builder and the workflow editor.

## License

GPLv2 or later.
