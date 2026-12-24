# LeadLoop – Form Builder & Automation

Build forms with drag and drop, place them anywhere with a shortcode, save every submission as a contact, and follow up automatically with workflows. Everything runs inside your own WordPress site: no outside account and no monthly fee.

This guide walks through the plugin screen by screen, using one example: a "Quote request" form for a cleaning service.

## Contents

- [Quick start: your first form in 5 minutes](#quick-start-your-first-form-in-5-minutes)

1. [Install](#1-install)
2. [Build a form](#2-build-a-form)
3. [Add a calculation](#3-add-a-calculation)
4. [Form settings, emails and style](#4-form-settings-emails-and-style)
5. [Put the form on a page](#5-put-the-form-on-a-page)
6. [Read submissions](#6-read-submissions)
7. [Contacts and tags](#7-contacts-and-tags)
8. [Workflows (automation)](#8-workflows-automation)
9. [Workflow recipes](#9-workflow-recipes)
10. [Good to know](#10-good-to-know)
11. [Troubleshooting](#11-troubleshooting)
12. [Privacy](#12-privacy)
13. [For developers](#13-for-developers)

## Quick start: your first form in 5 minutes

1. Activate the plugin, then open **LeadLoop > Add New**.
2. Type a name for the form at the top, for example "Contact us".
3. Click **Text**, **Email** and **Paragraph** in the left column. Click each field in the form and change its label on the right (Name, Email, Message). Switch **Required** on for the ones people must fill in.
4. Press **Save form**.
5. Press **Copy** next to the shortcode at the top.
6. Open the page where the form should appear, paste the shortcode and update the page.
7. Open the page as a visitor and send the form once to try it.
8. Look under **LeadLoop > Submissions**: your test is there. Under **LeadLoop > Contacts** you are now a contact.

That is a working form. The rest of this guide explains each screen, and section 9 has ready-made automations you can copy.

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

## 9. Workflow recipes

Each recipe lists the trigger and the steps in order. Create it under **LeadLoop > Workflows > Add New Workflow**, switch it on and save.

### Recipe 1 – Thank every new lead straight away

Use it when you want a personal reply the moment someone sends a form.

| | Setting |
|---|---|
| Trigger | A form is submitted → choose your form |
| Step 1 | Send an email → to **The contact** → subject `Thanks for your request, {name}` → write your message |

Tip: open **Available merge tags** in the email step and click a tag to add the person's name or one of their answers.

### Recipe 2 – Remind people who have not booked yet

Use it for a follow-up a few days later that stops by itself once the person becomes a customer.

| | Setting |
|---|---|
| Trigger | A tag is added to a contact → tag `new lead` |
| Step 1 | Wait → 2 days |
| Step 2 | Continue only if → **The contact does not have the tag** → `customer` |
| Step 3 | Send an email → to **The contact** → your reminder |

How it works: in the form's **Settings** tab, type `new lead` under "Tags to add". Every person who sends the form gets that tag, which starts this workflow. When someone books, open the contact and add the tag `customer`; the reminder is then skipped for that person.

### Recipe 3 – Tell your team about large requests

Use it with a form that has a Calculation field, so only requests above an amount reach your sales inbox.

| | Setting |
|---|---|
| Trigger | A form is submitted → choose your form |
| Step 1 | Continue only if → **An answer is greater than** → choose the Calculation field → `300` |
| Step 2 | Add tags → `big job` |
| Step 3 | Send an email → to **Another address** → your team's address → subject `Large request from {name}` → message `{all_fields}` |

### Recipe 4 – Send new contacts to another app

Use it to pass every new contact to a CRM or an automation tool that gives you a webhook address.

| | Setting |
|---|---|
| Trigger | A new contact is created |
| Step 1 | Send a webhook → paste the webhook address from the other app |

### Recipe 5 – A short email series

| | Setting |
|---|---|
| Trigger | A form is submitted → choose your form |
| Step 1 | Send an email → the first message |
| Step 2 | Wait → 1 day |
| Step 3 | Send an email → the second message |
| Step 4 | Wait → 3 days |
| Step 5 | Send an email → the third message |

### Checking a workflow

1. Switch the workflow on and save it.
2. Send the form yourself, using an email address you can read.
3. Open **LeadLoop > Workflows** and click the numbers under **Runs**. You should see yourself with the status Waiting, Finished or Stopped, and a history line for each step.
4. To test a wait quickly, set it to 1 minute, try it, then change it back.

## 10. Good to know

- A workflow runs only while it is switched on, and only for people saved as a contact. A submission with no email address and no phone number does not start a workflow.
- Waits rely on WordPress's scheduled tasks (WP-Cron), which only run when someone visits the site. On a quiet site the step after a wait can start late. A real server cron job that calls `wp-cron.php` every minute makes the timing reliable.
- When a workflow is switched off, contacts waiting in it are stopped when their wait ends.
- Spam protection: a hidden honeypot field, a security token fetched at submit time (so forms work on cached pages), and a limit of 5 submissions per visitor per form in 10 minutes.
- The form needs JavaScript to submit.
- Deleting the plugin from the Plugins screen removes all forms, submissions, contacts, tags, workflows and their history.

## 11. Troubleshooting

**The form does not appear on the page.** Check that the shortcode was pasted completely, including the square brackets, and that the number is the one shown next to your form under **LeadLoop > All Forms**.

**I do not receive the notification email.** Open the form, go to the **Emails** tab and check that "Email me each submission" is on and the address is right. The submission itself is always saved under **LeadLoop > Submissions**, even when an email does not arrive. If no email from your site arrives at all (for example password reset emails), the site's mail sending needs to be set up by your host or with an SMTP plugin.

**A workflow did not start.** Check three things: the workflow is switched on; the form saves people as contacts (form **Settings** tab); and the submission contained an email address or a phone number.

**A workflow stopped early.** Open its activity view and read the history of that person. "Condition not met" means a **Continue only if** step was not true for them.

**The step after a wait is late.** WordPress only runs scheduled tasks when someone visits the site. Ask your host to set up a cron job that calls `wp-cron.php` every minute.

**A message says "You have sent this form several times in a short while".** One visitor can send the same form 5 times in 10 minutes. Wait a few minutes and try again.

**The total of a calculation is 0.** Give every option of the Dropdown, Single Choice or Checkboxes field a number in its **Value** box, and check that the formula uses the right field tags.

## 12. Privacy

LeadLoop works with the WordPress privacy tools. **Tools > Export Personal Data** includes a person's contact record, the submissions linked to it and the submissions that contain their email address, and **Tools > Erase Personal Data** deletes them. Suggested text for your privacy policy is added to the WordPress privacy policy guide.

## 13. For developers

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
